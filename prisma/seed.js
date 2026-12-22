import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
const db = new PrismaClient();
const departments = [
  ["REG", "Регистратура", "REGISTRY"],
  ["THER", "Терапевтическое отделение", "CLINIC"],
  ["NEUR", "Неврологическое отделение", "CLINIC"],
  ["CARD", "Кардиологическое отделение", "CLINIC"],
];
const permissionNames = {
  "patients.read": "Просмотр карточек",
  "patients.write": "Изменение карточек",
  "encounters.write": "Регистрация обращений",
  "encounters.close": "Закрытие обращений",
  "records.read": "Просмотр медицинских записей",
  "records.write": "Добавление медицинских записей",
  "stays.write": "Оформление госпитализации и выписки",
  "reports.read": "Просмотр сводных отчётов",
  "users.manage": "Управление сотрудниками",
  "audit.read": "Просмотр журнала",
};
const roles = [
  [
    "REGISTRAR",
    "Регистратор",
    ["patients.read", "patients.write", "encounters.write", "reports.read"],
  ],
  [
    "DOCTOR",
    "Врач",
    [
      "patients.read",
      "records.read",
      "records.write",
      "stays.write",
      "encounters.close",
      "reports.read",
    ],
  ],
  [
    "NURSE",
    "Медицинская сестра",
    ["patients.read", "records.read", "records.write", "reports.read"],
  ],
  [
    "ADMIN",
    "Администратор",
    [
      "patients.read",
      "patients.write",
      "encounters.write",
      "users.manage",
      "audit.read",
      "reports.read",
    ],
  ],
  ["MANAGER", "Руководитель", ["reports.read"]],
];
try {
  const depts = {};
  for (const [code, name, type] of departments)
    depts[code] = await db.department.upsert({
      where: { code },
      update: {},
      create: { code, name, type },
    });
  for (const department of Object.values(depts).filter(
    (d) => d.type === "CLINIC",
  )) {
    for (const room of ["11", "14"]) {
      for (const number of [1, 2]) {
        const place = { departmentId: department.id, ward: "1", room, number };
        await db.bed.upsert({
          where: { departmentId_ward_room_number: place },
          update: {},
          create: place,
        });
      }
    }
  }
  for (const [code, name] of Object.entries(permissionNames))
    await db.permission.upsert({
      where: { code },
      update: { name },
      create: { code, name },
    });
  const roleMap = {};
  for (const [code, name, permissions] of roles) {
    const role = await db.role.upsert({
      where: { code },
      update: { name },
      create: { code, name },
    });
    roleMap[code] = role;
    for (const p of permissions) {
      const permission = await db.permission.findUniqueOrThrow({
        where: { code: p },
      });
      await db.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId: permission.id,
          },
        },
        update: {},
        create: { roleId: role.id, permissionId: permission.id },
      });
    }
  }
  const staff = [
    ["admin", "Соколов", "Алексей", "ADMIN", "REG"],
    ["registrar", "Морозова", "Елена", "REGISTRAR", "REG"],
    ["doctor", "Волков", "Илья", "DOCTOR", "THER"],
    ["nurse", "Белова", "Анна", "NURSE", "THER"],
    ["manager", "Орлова", "Мария", "MANAGER", "CARD"],
  ];
  const hash = await bcrypt.hash("Demo12345!", 12);
  const employees = {};
  for (const [login, lastName, firstName, role, dept] of staff) {
    const e = await db.employee.upsert({
      where: { login },
      update: {},
      create: {
        login,
        lastName,
        firstName,
        employeeNumber: "DEMO-" + login,
        passwordHash: hash,
        departmentId: depts[dept].id,
      },
    });
    employees[login] = e;
    await db.employeeRole.upsert({
      where: {
        employeeId_roleId: {
          employeeId: e.id,
          roleId: roleMap[role].id,
        },
      },
      update: {},
      create: { employeeId: e.id, roleId: roleMap[role].id },
    });
  }
  const people = [
    ["Петрова", "Ольга", "Сергеевна", "1987-04-12"],
    ["Смирнов", "Андрей", "Викторович", "1975-09-23"],
    ["Кузнецова", "Наталья", "Павловна", "1992-02-08"],
    ["Иванов", "Максим", "Олегович", "1981-06-17"],
    ["Соколова", "Ирина", "Андреевна", "1968-11-03"],
    ["Лебедев", "Дмитрий", "Игоревич", "1996-08-21"],
    ["Новикова", "Екатерина", "Романовна", "2000-03-15"],
    ["Фёдоров", "Павел", "Михайлович", "1970-12-09"],
  ];
  for (let i = 0; i < people.length; i++) {
    const [lastName, firstName, middleName, birth] = people[i];
    const cardNumber = "МК-ДЕМО-" + String(i + 1).padStart(3, "0");
    const p = await db.patient.upsert({
      where: { cardNumber },
      update: {},
      create: {
        cardNumber,
        lastName,
        firstName,
        middleName,
        birthDate: new Date(birth + "T00:00:00Z"),
        phone: "+7 000 000 00 " + String(i + 1).padStart(2, "0"),
      },
    });
    if (await db.encounter.count({ where: { patientId: p.id } })) continue;
    const date = new Date(Date.now() - (i + 1) * 86400000);
    const inpatient = i === 1 || i === 4;
    const e = await db.encounter.create({
      data: {
        patientId: p.id,
        departmentId:
          depts[i % 3 === 0 ? "CARD" : i % 3 === 1 ? "THER" : "NEUR"].id,
        registeredById: employees.registrar.id,
        responsibleDoctorId: employees.doctor.id,
        date,
        type: inpatient ? "INPATIENT" : "OUTPATIENT",
        status: i > 4 ? "CLOSED" : "OPEN",
        resultSummary: i > 4 ? "Учебный пример завершённого обращения" : null,
      },
    });
    await db.medicalRecord.create({
      data: {
        encounterId: e.id,
        authorId: employees.doctor.id,
        type: "EXAM",
        date,
        content: "Учебная запись об осмотре.",
        diagnosis: "Демонстрационная запись",
        recommendations: "Повторный осмотр по плану.",
      },
    });
    if (inpatient)
      await db.hospitalization.create({
        data: {
          encounterId: e.id,
          departmentId: depts.THER.id,
          doctorId: employees.doctor.id,
          admissionDate: new Date(
            date.toISOString().slice(0, 10) + "T00:00:00Z",
          ),
          ward: "1",
          room: String(10 + i),
          bedId: (
            await db.bed.findFirstOrThrow({
              where: {
                departmentId: depts.THER.id,
                room: String(10 + i),
                number: 1,
                ward: "1",
              },
            })
          ).id,
        },
      });
  }
  console.log("Демонстрационные данные готовы.");
} finally {
  await db.$disconnect();
}
