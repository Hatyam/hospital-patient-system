BEGIN;
CREATE TABLE beds (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(department_id),
  ward VARCHAR(30) NOT NULL,
  room VARCHAR(30) NOT NULL,
  number INTEGER NOT NULL CHECK (number > 0),
  UNIQUE (department_id, ward, room, number)
);
ALTER TABLE hospitalizations ADD COLUMN bed_id INTEGER REFERENCES beds(id);
-- Preserve recorded locations and allocate distinct places to simultaneous legacy stays.
CREATE TEMP TABLE previous_places ON COMMIT DROP AS
SELECT hospitalization_id, department_id, coalesce(ward,'1') AS ward,
       coalesce(room_number,'Без номера') AS room,
       row_number() OVER (PARTITION BY department_id,coalesce(ward,'1'),coalesce(room_number,'Без номера')
                          ORDER BY hospitalization_id)::int AS number
FROM hospitalizations WHERE status='ACTIVE';
INSERT INTO beds(department_id,ward,room,number)
SELECT department_id,ward,room,number FROM previous_places;
UPDATE hospitalizations h SET bed_id=b.id FROM previous_places p
JOIN beds b USING (department_id,ward,room,number)
WHERE h.hospitalization_id=p.hospitalization_id;
CREATE UNIQUE INDEX one_active_stay_per_bed ON hospitalizations(bed_id) WHERE status='ACTIVE';
ALTER TABLE hospitalizations ADD CONSTRAINT active_stay_has_bed CHECK(status <> 'ACTIVE' OR bed_id IS NOT NULL);
GRANT SELECT ON beds TO supb_app;
COMMIT;
