import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32)
  throw new Error("JWT_SECRET must contain at least 32 characters");
const prisma = new PrismaClient();
const app = express();
app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
      },
    },
  }),
);
app.use(express.json({ limit: "64kb" }));
app.use(cookieParser());
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const origin = req.get("origin");
    if (origin && new URL(origin).host !== req.get("host"))
      return res.status(403).json({ error: "Недопустимый источник запроса" });
    if (!req.is("application/json"))
      return res.status(415).json({ error: "Ожидается JSON" });
  }
  next();
});
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const route = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
const id = (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647)
    fail(400, "Некорректный идентификатор");
  return n;
};
const text = (max = 80) => z.string().trim().min(1).max(max);
const optionalText = (max = 150) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null);
const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v + "T00:00:00Z");
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Некорректная дата");
const today = () => new Date().toISOString().slice(0, 10);
const asDate = (v) => new Date(v + "T00:00:00Z");
const isoDateTime = z.string().datetime({ offset: true });
const patientInput = z.object({
  lastName: text(),
  firstName: text(),
  middleName: optionalText(80),
  birthDate: dateString.refine(
    (v) => v >= "1900-01-01" && v <= today(),
    "Проверьте дату рождения",
  ),
  phone: optionalText(30),
  email: z
    .string()
    .trim()
    .email()
    .max(150)
    .or(z.literal(""))
    .nullable()
    .optional()
    .transform((v) => v || null),
});
const userSelect = {
  id: true,
  login: true,
  firstName: true,
  lastName: true,
  middleName: true,
  active: true,
  departmentId: true,
  department: true,
  roles: {
    include: {
      role: {
        include: { permissions: { include: { permission: true } } },
      },
    },
  },
};
function publicUser(u) {
  return {
    id: u.id,
    login: u.login,
    firstName: u.firstName,
    lastName: u.lastName,
    middleName: u.middleName,
    active: u.active,
    departmentId: u.departmentId,
    department: u.department.name,
    roles: u.roles.map((r) => ({ code: r.role.code, name: r.role.name })),
    permissions: [
      ...new Set(
        u.roles.flatMap((r) =>
          r.role.permissions.map((p) => p.permission.code),
        ),
      ),
    ],
  };
}
const auth = route(async (req, res, next) => {
  let payload;
  try {
    payload = jwt.verify(req.cookies.supt_session || "", secret, {
      algorithms: ["HS256"],
    });
  } catch {
    return res.status(401).json({ error: "Войдите в систему" });
  }
  const u = await prisma.employee.findUnique({
    where: { id: Number(payload.sub) },
    select: userSelect,
  });
  if (!u?.active)
    return res.status(401).json({ error: "Учётная запись недоступна" });
  req.user = publicUser(u);
  next();
});
const permit = (code) => (req, res, next) =>
  req.user.permissions.includes(code)
    ? next()
    : res.status(403).json({ error: "Недостаточно прав" });
const write = (user, fn) =>
  prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.actor_id', ${String(
      user.id,
    )}, true), set_config('app.actor_login', ${user.login}, true)`;
    return fn(tx);
  });
const cookieOptions = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.COOKIE_SECURE === "true",
  maxAge: 8 * 60 * 60 * 1000,
  path: "/",
};
app.post(
  "/api/auth/login",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Слишком много попыток. Попробуйте позже." },
  }),
  route(async (req, res) => {
    const { login, password } = z
      .object({ login: text(60), password: z.string().min(1).max(200) })
      .parse(req.body);
    const employee = await prisma.employee.findUnique({
      where: { login },
      select: { ...userSelect, passwordHash: true },
    });
    const valid =
      employee &&
      employee.active &&
      (await bcrypt.compare(password, employee.passwordHash));
    await prisma.auditEvent.create({
      data: {
        actorId: employee?.id ?? null,
        actorLogin: login,
        action: valid ? "LOGIN" : "LOGIN_FAILED",
        entityType: "session",
      },
    });
    if (!valid) fail(401, "Неверный логин или пароль");
    const token = jwt.sign({}, secret, {
      subject: String(employee.id),
      expiresIn: "8h",
      algorithm: "HS256",
    });
    res.cookie("supt_session", token, cookieOptions).json(publicUser(employee));
  }),
);
app.post(
  "/api/auth/logout",
  auth,
  route(async (req, res) => {
    await prisma.auditEvent.create({
      data: {
        actorId: req.user.id,
        actorLogin: req.user.login,
        action: "LOGOUT",
        entityType: "session",
      },
    });
    res.clearCookie("supt_session", { path: "/" }).json({ ok: true });
  }),
);
app.get("/api/auth/me", auth, (req, res) => res.json(req.user));
app.get(
  "/api/departments",
  auth,
  route(async (_req, res) =>
    res.json(
      await prisma.department.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
      }),
    ),
  ),
);
app.get(
  "/api/doctors",
  auth,
  permit("patients.read"),
  route(async (_req, res) => {
    const rows = await prisma.employee.findMany({
      where: {
        active: true,
        roles: { some: { role: { code: "DOCTOR" } } },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        middleName: true,
        departmentId: true,
      },
      orderBy: { lastName: "asc" },
    });
    res.json(rows);
  }),
);
app.get(
  "/api/handoff",
  auth,
  permit("encounters.close"),
  route(async (_req, res) => {
    const rows = await prisma.encounter.findMany({
      where: { status: "OPEN" },
      orderBy: [{ date: "asc" }, { id: "asc" }],
      select: {
        id: true,
        type: true,
        patientId: true,
        patient: {
          select: { lastName: true, firstName: true, middleName: true },
        },
        department: { select: { name: true } },
        hospitalization: { select: { status: true } },
        _count: { select: { records: { where: { type: "EXAM" } } } },
      },
    });
    const tasks = [];
    for (const row of rows) {
      const add = (kind) =>
        tasks.push({
          encounterId: row.id,
          patientId: row.patientId,
          patient: row.patient,
          department: row.department.name,
          kind,
        });
      if (!row._count.records) add("exam");
      if (row.type === "INPATIENT" && !row.hospitalization) add("admit");
      if (row.hospitalization?.status === "DISCHARGED") add("close");
    }
    res.json(tasks);
  }),
);
app.get(
  "/api/dashboard",
  auth,
  permit("reports.read"),
  route(async (_req, res) => {
    const [patients, encounters, activeStays, open, summary] =
      await Promise.all([
        prisma.patient.count({ where: { archivedAt: null } }),
        prisma.encounter.count(),
        prisma.hospitalization.count({ where: { status: "ACTIVE" } }),
        prisma.encounter.count({ where: { status: "OPEN" } }),
        prisma.$queryRaw`SELECT department_name AS name, encounter_count::int AS count FROM v_encounter_summary ORDER BY department_name`,
      ]);
    res.json({ patients, encounters, activeStays, open, summary });
  }),
);
app.get(
  "/api/patients",
  auth,
  permit("patients.read"),
  route(async (req, res) => {
    const q = String(req.query.q || "")
      .trim()
      .slice(0, 100);
    const archived = req.query.archived === "true";
    const date = String(req.query.birthDate || "");
    const where = { archivedAt: archived ? { not: null } : null };
    if (date) where.birthDate = asDate(dateString.parse(date));
    if (q) {
      const words = q.split(/\s+/).slice(0, 5);
      where.AND = words.map((word) => ({
        OR: ["lastName", "firstName", "middleName", "cardNumber"].map(
          (field) => ({
            [field]: { contains: word, mode: "insensitive" },
          }),
        ),
      }));
    }
    res.json(
      await prisma.patient.findMany({
        where,
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        take: 200,
      }),
    );
  }),
);
async function duplicates(db, data, excludeId) {
  return db.patient.findMany({
    where: {
      lastName: { equals: data.lastName, mode: "insensitive" },
      firstName: { equals: data.firstName, mode: "insensitive" },
      birthDate: asDate(data.birthDate),
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    take: 20,
  });
}
app.post(
  "/api/patients/duplicates",
  auth,
  permit("patients.write"),
  route(async (req, res) => {
    const data = patientInput.parse(req.body);
    res.json(await duplicates(prisma, data));
  }),
);
app.post(
  "/api/patients",
  auth,
  permit("patients.write"),
  route(async (req, res) => {
    const data = patientInput
      .extend({ confirmDuplicate: z.boolean().optional() })
      .parse(req.body);
    const result = await write(req.user, async (tx) => {
      const lockKey = JSON.stringify([
        data.lastName.toLocaleLowerCase(),
        data.firstName.toLocaleLowerCase(),
        data.birthDate,
      ]);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text`;
      const matches = await duplicates(tx, data);
      if (matches.length && !data.confirmDuplicate)
        fail(
          409,
          "Найдены похожие карточки. Подтвердите создание после проверки.",
        );
      const { confirmDuplicate, ...fields } = data;
      return tx.patient.create({
        data: {
          ...fields,
          birthDate: asDate(data.birthDate),
          cardNumber: "МК-" + randomUUID().slice(0, 12).toUpperCase(),
        },
      });
    });
    res.status(201).json(result);
  }),
);
app.get(
  "/api/patients/:id",
  auth,
  permit("patients.read"),
  route(async (req, res) => {
    const p = await prisma.patient.findUnique({
      where: { id: id(req.params.id) },
      include: {
        encounters: {
          orderBy: { date: "desc" },
          include: {
            department: true,
            responsibleDoctor: {
              select: {
                firstName: true,
                lastName: true,
                middleName: true,
              },
            },
            registeredBy: {
              select: { firstName: true, lastName: true, middleName: true },
            },
            hospitalization: {
              include: {
                department: true,
                doctor: {
                  select: { firstName: true, lastName: true, middleName: true },
                },
              },
            },
            ...(req.user.permissions.includes("records.read")
              ? {
                  records: {
                    orderBy: { date: "desc" },
                    include: {
                      author: {
                        select: {
                          firstName: true,
                          lastName: true,
                          middleName: true,
                        },
                      },
                    },
                  },
                }
              : {}),
          },
        },
      },
    });
    if (!p) fail(404, "Карточка не найдена");
    res.json(p);
  }),
);
app.patch(
  "/api/patients/:id",
  auth,
  permit("patients.write"),
  route(async (req, res) => {
    const data = patientInput.parse(req.body);
    const p = await write(req.user, async (tx) => {
      const existing = await tx.patient.findUnique({
        where: { id: id(req.params.id) },
      });
      if (!existing || existing.archivedAt)
        fail(404, "Активная карточка не найдена");
      const matches = await duplicates(tx, data, existing.id);
      if (matches.length) fail(409, "Карточка с такими данными уже существует");
      return tx.patient.update({
        where: { id: existing.id },
        data: { ...data, birthDate: asDate(data.birthDate) },
      });
    });
    res.json(p);
  }),
);
app.post(
  "/api/patients/:id/archive",
  auth,
  permit("patients.write"),
  route(async (req, res) => {
    const p = await write(req.user, async (tx) => {
      const patientId = id(req.params.id);
      const rows =
        await tx.$queryRaw`SELECT patient_id FROM patients WHERE patient_id = ${patientId} FOR UPDATE`;
      if (!rows.length) fail(404, "Карточка не найдена");
      if (
        await tx.encounter.count({
          where: {
            patientId,
            OR: [{ status: "OPEN" }, { hospitalization: { status: "ACTIVE" } }],
          },
        })
      )
        fail(409, "Есть незавершённые обращения или госпитализации");
      return tx.patient.update({
        where: { id: patientId },
        data: { archivedAt: new Date() },
      });
    });
    res.json(p);
  }),
);
app.post(
  "/api/encounters",
  auth,
  permit("encounters.write"),
  route(async (req, res) => {
    const data = z
      .object({
        patientId: z.number().int().positive(),
        departmentId: z.number().int().positive(),
        responsibleDoctorId: z.number().int().positive().nullable().optional(),
        date: isoDateTime,
        type: z.enum(["OUTPATIENT", "INPATIENT"]),
      })
      .parse(req.body);
    const e = await write(req.user, async (tx) => {
      const patient = await tx.patient.findUnique({
        where: { id: data.patientId },
      });
      const department = await tx.department.findUnique({
        where: { id: data.departmentId },
      });
      if (!patient || patient.archivedAt || !department?.active)
        fail(400, "Проверьте пациента и подразделение");
      if (
        data.responsibleDoctorId &&
        !(await tx.employee.findFirst({
          where: {
            id: data.responsibleDoctorId,
            active: true,
            roles: { some: { role: { code: "DOCTOR" } } },
          },
        }))
      )
        fail(400, "Врач не найден");
      return tx.encounter.create({
        data: {
          ...data,
          date: new Date(data.date),
          registeredById: req.user.id,
        },
      });
    });
    res.status(201).json(e);
  }),
);
app.get(
  "/api/encounters",
  auth,
  permit("patients.read"),
  route(async (_req, res) => {
    res.json(
      await prisma.encounter.findMany({
        take: 200,
        orderBy: { date: "desc" },
        include: {
          patient: true,
          department: true,
          hospitalization: true,
        },
      }),
    );
  }),
);
app.post(
  "/api/encounters/:id/close",
  auth,
  permit("encounters.close"),
  route(async (req, res) => {
    const { resultSummary } = z
      .object({ resultSummary: text(2000) })
      .parse(req.body);
    const e = await write(req.user, async (tx) => {
      const encounter = await tx.encounter.findUnique({
        where: { id: id(req.params.id) },
        include: { hospitalization: true },
      });
      if (!encounter || encounter.status !== "OPEN")
        fail(409, "Обращение отсутствует или уже закрыто");
      if (encounter.hospitalization?.status === "ACTIVE")
        fail(409, "Сначала оформите выписку");
      if (encounter.type === "INPATIENT" && !encounter.hospitalization)
        fail(409, "Сначала оформите госпитализацию");
      return tx.encounter.update({
        where: { id: encounter.id },
        data: { status: "CLOSED", resultSummary },
      });
    });
    res.json(e);
  }),
);
app.post(
  "/api/encounters/:id/records",
  auth,
  permit("records.write"),
  route(async (req, res) => {
    const data = z
      .object({
        type: z.enum(["EXAM", "PROCEDURE", "OTHER"]),
        diagnosis: optionalText(2000),
        recommendations: optionalText(2000),
        content: text(5000),
      })
      .parse(req.body);
    if (
      !req.user.roles.some((r) => r.code === "DOCTOR") &&
      (data.type !== "PROCEDURE" || data.diagnosis || data.recommendations)
    )
      fail(403, "Доступна только запись процедуры");
    const record = await write(req.user, async (tx) => {
      const encounter = await tx.encounter.findUnique({
        where: { id: id(req.params.id) },
      });
      if (!encounter || encounter.status !== "OPEN")
        fail(409, "Обращение отсутствует или закрыто");
      return tx.medicalRecord.create({
        data: {
          ...data,
          encounterId: encounter.id,
          authorId: req.user.id,
        },
      });
    });
    res.status(201).json(record);
  }),
);
app.get(
  "/api/beds",
  auth,
  permit("patients.read"),
  route(async (_req, res) => {
    const beds = await prisma.bed.findMany({
      where: { department: { active: true } },
      orderBy: [
        { department: { name: "asc" } },
        { ward: "asc" },
        { room: "asc" },
        { number: "asc" },
      ],
      include: {
        department: { select: { name: true } },
        stays: {
          where: { status: "ACTIVE" },
          select: {
            encounter: {
              select: {
                patient: {
                  select: {
                    id: true,
                    lastName: true,
                    firstName: true,
                    middleName: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    res.json(
      beds.map(({ stays, ...bed }) => ({
        ...bed,
        patient: stays[0]?.encounter.patient ?? null,
      })),
    );
  }),
);

app.post(
  "/api/training",
  auth,
  permit("encounters.write"),
  route(async (req, res) => {
    const { run } = z.object({ run: z.string().uuid() }).parse(req.body);
    const cardNumber = "УЧ-" + run;
    const patient = await write(req.user, (tx) =>
      tx.patient.upsert({
        where: { cardNumber },
        update: {},
        create: {
          cardNumber,
          lastName: "Учебная",
          firstName: "Алиса",
          middleName: "Демовна",
          birthDate: asDate("2000-05-15"),
        },
        select: { id: true },
      }),
    );
    res.json(patient);
  }),
);
app.get(
  "/api/training/:run",
  auth,
  permit("patients.read"),
  route(async (req, res) => {
    const run = z.string().uuid().parse(req.params.run);
    const patient = await prisma.patient.findUnique({
      where: { cardNumber: "УЧ-" + run },
      select: {
        id: true,
        encounters: {
          where: { type: "INPATIENT" },
          orderBy: { id: "asc" },
          take: 1,
          select: {
            id: true,
            status: true,
            hospitalization: { select: { status: true, bedId: true } },
          },
        },
      },
    });
    if (!patient) fail(404, "Учебная смена не найдена");
    const encounter = patient.encounters[0],
      stay = encounter?.hospitalization;
    res.json({
      patientId: patient.id,
      encounterId: encounter?.id,
      steps: [
        !!encounter,
        !!stay?.bedId,
        stay?.status === "DISCHARGED",
        encounter?.status === "CLOSED",
      ],
    });
  }),
);
app.post(
  "/api/encounters/:id/hospitalization",
  auth,
  permit("stays.write"),
  route(async (req, res) => {
    const data = z
      .object({
        departmentId: z.number().int().positive(),
        admissionDate: dateString,
        bedId: z.number().int().positive().optional(),
        ward: optionalText(30),
        room: optionalText(30),
      })
      .parse(req.body);
    const stay = await write(req.user, async (tx) => {
      const encounter = await tx.encounter.findUnique({
        where: { id: id(req.params.id) },
        include: { hospitalization: true },
      });
      if (
        !encounter ||
        encounter.type !== "INPATIENT" ||
        encounter.status !== "OPEN" ||
        encounter.hospitalization
      )
        fail(409, "Госпитализация для этого обращения недоступна");
      if (
        !(await tx.department.findFirst({
          where: { id: data.departmentId, active: true },
        }))
      )
        fail(400, "Подразделение не найдено");
      if (data.admissionDate < encounter.date.toISOString().slice(0, 10))
        fail(400, "Дата поступления раньше обращения");
      const bed = await tx.bed.findFirst({
        where: {
          departmentId: data.departmentId,
          id: data.bedId,
          room: data.bedId ? undefined : data.room || undefined,
          ward: data.bedId ? undefined : data.ward || undefined,
          stays: { none: { status: "ACTIVE" } },
        },
        orderBy: { id: "asc" },
      });
      if (!bed)
        fail(
          409,
          "Свободной койки по этим параметрам нет. Обновите список мест.",
        );
      return tx.hospitalization.create({
        data: {
          ...data,
          bedId: bed.id,
          ward: bed.ward,
          room: bed.room,
          admissionDate: asDate(data.admissionDate),
          encounterId: encounter.id,
          doctorId: req.user.id,
        },
      });
    });
    res.status(201).json(stay);
  }),
);
app.post(
  "/api/hospitalizations/:id/discharge",
  auth,
  permit("stays.write"),
  route(async (req, res) => {
    const { dischargeDate } = z
      .object({ dischargeDate: dateString })
      .parse(req.body);
    const stay = await write(req.user, async (tx) => {
      const rows =
        await tx.$queryRaw`SELECT hospitalization_id FROM hospitalizations WHERE hospitalization_id = ${id(
          req.params.id,
        )} FOR UPDATE`;
      if (!rows.length) fail(404, "Госпитализация не найдена");
      const current = await tx.hospitalization.findUnique({
        where: { id: id(req.params.id) },
      });
      if (
        current.status !== "ACTIVE" ||
        dischargeDate < current.admissionDate.toISOString().slice(0, 10)
      )
        fail(409, "Проверьте статус и дату выписки");
      return tx.hospitalization.update({
        where: { id: current.id },
        data: {
          status: "DISCHARGED",
          dischargeDate: asDate(dischargeDate),
        },
      });
    });
    res.json(stay);
  }),
);
app.get(
  "/api/employees",
  auth,
  permit("users.manage"),
  route(async (_req, res) => {
    const employees = await prisma.employee.findMany({
      select: userSelect,
      orderBy: { lastName: "asc" },
    });
    res.json(employees.map(publicUser));
  }),
);
app.get(
  "/api/roles",
  auth,
  permit("users.manage"),
  route(async (_req, res) =>
    res.json(await prisma.role.findMany({ orderBy: { name: "asc" } })),
  ),
);
app.post(
  "/api/employees",
  auth,
  permit("users.manage"),
  route(async (req, res) => {
    const data = z
      .object({
        firstName: text(),
        lastName: text(),
        middleName: optionalText(80),
        login: z
          .string()
          .trim()
          .regex(/^[a-zA-Z0-9._-]{3,60}$/),
        password: z.string().min(8).max(100),
        departmentId: z.number().int().positive(),
        roleId: z.number().int().positive(),
      })
      .parse(req.body);
    const hash = await bcrypt.hash(data.password, 12);
    const employee = await write(req.user, async (tx) => {
      if (
        !(await tx.department.findFirst({
          where: { id: data.departmentId, active: true },
        })) ||
        !(await tx.role.findUnique({ where: { id: data.roleId } }))
      )
        fail(400, "Подразделение или роль не найдены");
      const { password, roleId, ...fields } = data;
      return tx.employee.create({
        data: {
          ...fields,
          passwordHash: hash,
          employeeNumber: "С-" + randomUUID().slice(0, 12),
          roles: { create: { roleId } },
        },
        select: userSelect,
      });
    });
    res.status(201).json(publicUser(employee));
  }),
);
app.patch(
  "/api/employees/:id",
  auth,
  permit("users.manage"),
  route(async (req, res) => {
    const data = z
      .object({
        active: z.boolean(),
        roleId: z.number().int().positive(),
      })
      .parse(req.body);
    const employeeId = id(req.params.id);
    if (employeeId === req.user.id)
      fail(409, "Нельзя изменить собственную учётную запись");
    const employee = await write(req.user, async (tx) => {
      if (
        !(await tx.employee.findUnique({
          where: { id: employeeId },
        })) ||
        !(await tx.role.findUnique({ where: { id: data.roleId } }))
      )
        fail(404, "Сотрудник или роль не найдены");
      await tx.employeeRole.deleteMany({ where: { employeeId } });
      return tx.employee.update({
        where: { id: employeeId },
        data: {
          active: data.active,
          roles: { create: { roleId: data.roleId } },
        },
        select: userSelect,
      });
    });
    res.json(publicUser(employee));
  }),
);
app.get(
  "/api/audit",
  auth,
  permit("audit.read"),
  route(async (_req, res) =>
    res.json(
      await prisma.auditEvent.findMany({
        orderBy: { eventTime: "desc" },
        take: 200,
      }),
    ),
  ),
);
app.use("/api", (_req, res) =>
  res.status(404).json({ error: "Маршрут не найден" }),
);
app.use(express.static(path.join(root, "public")));
app.use((err, _req, res, _next) => {
  if (err instanceof z.ZodError)
    return res.status(400).json({
      error: "Проверьте введённые данные",
      issues: err.issues.map((i) => ({
        field: i.path.join("."),
        message: i.message,
      })),
    });
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002")
      return res.status(409).json({ error: "Такая запись уже существует" });
    if (err.code === "P2003" || err.code === "P2025")
      return res
        .status(409)
        .json({ error: "Связанная запись не найдена или недоступна" });
  }
  if (err.status && err.status < 500)
    return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "Внутренняя ошибка сервера" });
});
const server = app.listen(Number(process.env.PORT || 3000), "0.0.0.0", () =>
  console.log("Hospital app listening on port " + (process.env.PORT || 3000)),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    }),
  );
