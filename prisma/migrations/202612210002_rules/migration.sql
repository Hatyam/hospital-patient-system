ALTER TABLE encounters ADD CONSTRAINT encounter_type_check CHECK (encounter_type IN ('OUTPATIENT','INPATIENT'));
ALTER TABLE encounters ADD CONSTRAINT encounter_status_check CHECK (status IN ('OPEN','CLOSED'));
ALTER TABLE hospitalizations ADD CONSTRAINT stay_status_check CHECK (status IN ('ACTIVE','DISCHARGED'));
ALTER TABLE hospitalizations ADD CONSTRAINT stay_dates_check CHECK (
  (status = 'ACTIVE' AND discharge_date IS NULL) OR
  (status = 'DISCHARGED' AND discharge_date IS NOT NULL AND discharge_date >= admission_date)
);
ALTER TABLE medical_records ADD CONSTRAINT record_type_check CHECK (record_type IN ('EXAM','PROCEDURE','OTHER'));

CREATE FUNCTION audit_row() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE
  old_data jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  new_data jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
  fields jsonb;
  key_name text;
BEGIN
  SELECT coalesce(jsonb_agg(k ORDER BY k), '[]'::jsonb) INTO fields
  FROM (SELECT jsonb_object_keys(old_data || new_data) AS k) keys
  WHERE old_data -> k IS DISTINCT FROM new_data -> k;
  key_name := CASE TG_TABLE_NAME
    WHEN 'patients' THEN 'patient_id' WHEN 'employees' THEN 'employee_id'
    WHEN 'encounters' THEN 'encounter_id' WHEN 'hospitalizations' THEN 'hospitalization_id'
    WHEN 'medical_records' THEN 'medical_record_id' ELSE 'employee_id' END;
  INSERT INTO public.audit_events(actor_employee_id, actor_login_snapshot, action, entity_type, entity_id, changed_fields)
  VALUES (nullif(current_setting('app.actor_id', true),'')::int,
    nullif(current_setting('app.actor_login', true),''), TG_OP, TG_TABLE_NAME,
    coalesce(new_data ->> key_name, old_data ->> key_name), fields);
  RETURN coalesce(NEW, OLD);
END;
$$;
CREATE TRIGGER patients_audit AFTER INSERT OR UPDATE OR DELETE ON patients FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER employees_audit AFTER INSERT OR UPDATE OR DELETE ON employees FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER encounters_audit AFTER INSERT OR UPDATE OR DELETE ON encounters FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER stays_audit AFTER INSERT OR UPDATE OR DELETE ON hospitalizations FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER records_audit AFTER INSERT OR UPDATE OR DELETE ON medical_records FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER employee_roles_audit AFTER INSERT OR DELETE ON employee_roles FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE VIEW v_patient_history AS
SELECT p.patient_id, p.medical_card_number, e.encounter_id, e.encounter_date, e.encounter_type,
 e.status, d.department_name, h.hospitalization_id
FROM patients p JOIN encounters e ON e.patient_id=p.patient_id
JOIN departments d ON d.department_id=e.department_id
LEFT JOIN hospitalizations h ON h.encounter_id=e.encounter_id;
CREATE VIEW v_current_hospitalizations AS
SELECT h.hospitalization_id, p.patient_id, p.medical_card_number, d.department_name, h.ward,
 h.room_number, h.admission_date FROM hospitalizations h
JOIN encounters e ON e.encounter_id=h.encounter_id JOIN patients p ON p.patient_id=e.patient_id
JOIN departments d ON d.department_id=h.department_id WHERE h.status='ACTIVE';
CREATE VIEW v_encounter_summary AS
SELECT d.department_id, d.department_name, count(e.encounter_id) AS encounter_count
FROM departments d LEFT JOIN encounters e ON e.department_id=d.department_id
GROUP BY d.department_id, d.department_name;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supb_app') THEN
    CREATE ROLE supb_app LOGIN PASSWORD 'supb-app-local-demo';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supb_reporting') THEN
    CREATE ROLE supb_reporting NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO supb_app, supb_reporting;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO supb_app;
GRANT INSERT, UPDATE ON patients, employees, encounters, hospitalizations, medical_records TO supb_app;
GRANT INSERT, DELETE ON employee_roles TO supb_app;
GRANT INSERT ON audit_events TO supb_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO supb_app;
GRANT SELECT ON v_encounter_summary TO supb_reporting;
