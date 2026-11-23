import { Patient, Medicine, DoseRecord, Reading, PatientNote, AgentLogEntry, ApprovalCard, LabTest, MedChange } from "@/types/careloop";

// Helper to generate ISO dates for the last N days
function getPastDate(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().split("T")[0];
}

function getPastTimestamp(daysAgo: number, timeStr = "08:00:00"): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.toISOString().split("T")[0]}T${timeStr}Z`;
}

// 1. Ramesh Kumar (62, Hypertension, Hindi, often misses evening dose)
export const rameshKumar: {
  patient: Patient;
  medicines: Medicine[];
  doses: DoseRecord[];
  readings: Reading[];
  notes: PatientNote[];
  agentLogs: AgentLogEntry[];
  tests: LabTest[];
  medChanges: MedChange[];
} = {
  patient: {
    id: "pat-ramesh-kumar",
    name: "Ramesh Kumar",
    age: 62,
    gender: "Male",
    language: "Hindi",
    conditions: ["Hypertension"],
    targets: { bp_systolic: 130, bp_diastolic: 80 },
    familyContact: { name: "Suresh Kumar", relation: "Son", phone: "+91 98765 43210" },
    patientConsented: true,
    joinCode: "RK6281",
    doctorId: "demo-doctor",
    demo: true,
    triageColor: "amber",
    triageReason: "Evening Amlodipine missed 4 of last 7 days; BP 148/92 consistently above target 130/80",
    reviewed: false,
    lastVisitDate: getPastDate(15),
    updatedAt: new Date().toISOString(),
  },
  medicines: [
    {
      id: "med-rk-1",
      name: "Telmisartan",
      dose: "40 mg",
      frequency: "OD",
      timing: "7:00 AM (Morning)",
      rawText: "Telmisartan 40 mg OD 7 am",
      startDate: getPastDate(45),
      prescribedBy: "Dr. A. Verma",
    },
    {
      id: "med-rk-2",
      name: "Amlodipine",
      dose: "5 mg",
      frequency: "OD",
      timing: "8:00 PM (Dinner)",
      rawText: "Amlodipine 5 mg OD at dinner",
      startDate: getPastDate(45),
      prescribedBy: "Dr. A. Verma",
    },
  ],
  doses: Array.from({ length: 35 }).flatMap((_, i) => {
    const daysAgo = 34 - i;
    const date = getPastDate(daysAgo);
    // Morning Telmisartan: consistently taken
    const morningTaken = true;
    // Evening Amlodipine: misses frequently (misses on days 1, 3, 4, 6, 9, etc.)
    const eveningMissed = [1, 3, 4, 6, 9, 12, 15, 17, 20, 24, 27, 30].includes(daysAgo);

    return [
      {
        id: `dose-rk-m-${daysAgo}`,
        medicine: "Telmisartan 40 mg",
        rawText: "Telmisartan 40 mg OD 7 am",
        date,
        timeOfDay: "7:00 AM (Morning)",
        taken: morningTaken,
        status: "taken",
        timestamp: getPastTimestamp(daysAgo, "07:15:00"),
      },
      {
        id: `dose-rk-e-${daysAgo}`,
        medicine: "Amlodipine 5 mg",
        rawText: "Amlodipine 5 mg OD at dinner",
        date,
        timeOfDay: "8:00 PM (Dinner)",
        taken: !eveningMissed,
        status: eveningMissed ? "not_taken" : "taken",
        timestamp: getPastTimestamp(daysAgo, "20:30:00"),
      },
    ];
  }),
  readings: Array.from({ length: 35 }).map((_, i) => {
    const daysAgo = 34 - i;
    // Higher BP when evening dose missed
    const missed = [1, 3, 4, 6, 9, 12, 15, 17, 20, 24, 27, 30].includes(daysAgo);
    const sys = missed ? 146 + (i % 6) : 134 + (i % 4);
    const dia = missed ? 92 + (i % 4) : 82 + (i % 4);
    return {
      id: `read-rk-${daysAgo}`,
      date: getPastDate(daysAgo),
      timestamp: getPastTimestamp(daysAgo, "08:30:00"),
      bp_systolic: sys,
      bp_diastolic: dia,
      weight_kg: 71.5,
      symptoms: missed ? ["Mild morning headache"] : [],
      source: "chat",
      notes: missed ? "Reported morning heaviness in head" : undefined,
    };
  }),
  notes: [
    {
      id: "note-rk-1",
      date: getPastDate(1),
      timestamp: getPastTimestamp(1, "21:00:00"),
      text: "डॉक्टर साहब, रात को खाना खाने के बाद काम में व्यस्त रहने से कई बार एमलोडिपिन भूल जाता हूँ। क्या सुबह दोनों साथ ले सकता हूँ?",
      originalText: "डॉक्टर साहब, रात को खाना खाने के बाद काम में व्यस्त रहने से कई बार एमलोडिपिन भूल जाता हूँ। क्या सुबह दोनों साथ ले सकता हूँ?",
      originalLanguage: "Hindi",
      englishText: "Doctor, after having dinner at night, I often forget Amlodipine due to being busy with work. Can I take both together in the morning?",
      extracted: {
        missed_doses: [{ medicine: "Amlodipine 5 mg", time: "Dinner" }],
        medicine_not_working: false,
        side_effects: [],
        symptoms: [],
        question_about_medicine: true,
        language: "Hindi",
      },
      status: "sent_to_doctor",
    },
  ],
  agentLogs: [
    {
      id: "log-rk-1",
      date: getPastDate(1),
      timestamp: getPastTimestamp(1, "21:02:00"),
      whatSaw: "Patient missed evening Amlodipine 4 of 7 days; asked if can double/take in morning. BP 148/92.",
      plan: "1. Acknowledge kindly in Hindi. 2. Create approval card for doctor with patient's exact words. 3. Do not advise on dose timing.",
      why: "Rule 3.3 prohibits advising whether to combine medicines. Doctor approval required.",
      whatDid: "Sent fixed reassurance in Hindi. Alerted doctor via Approvals card.",
    },
  ],
  tests: [
    { id: "test-rk-1", name: "Serum Creatinine", date: getPastDate(45), value: "0.9", unit: "mg/dL", normalRange: "0.7 - 1.2", status: "normal" },
    { id: "test-rk-2", name: "Serum Potassium", date: getPastDate(45), value: "4.4", unit: "mEq/L", normalRange: "3.5 - 5.0", status: "normal" },
    { id: "test-rk-3", name: "12-Lead ECG", date: getPastDate(60), value: "Normal sinus rhythm", unit: "report", normalRange: "Normal sinus rhythm", status: "normal" },
    { id: "test-rk-4", name: "Urine Albumin-Creatinine Ratio (uACR)", date: getPastDate(420), value: "18", unit: "mg/g", normalRange: "< 30", status: "normal" },
  ],
  medChanges: [],
};

// 2. Anjali Das (48, Type 2 Diabetes and Hypertension, Bengali)
export const anjaliDas: {
  patient: Patient;
  medicines: Medicine[];
  doses: DoseRecord[];
  readings: Reading[];
  notes: PatientNote[];
  agentLogs: AgentLogEntry[];
  tests: LabTest[];
  medChanges: MedChange[];
} = {
  patient: {
    id: "pat-anjali-das",
    name: "Anjali Das",
    age: 48,
    gender: "Female",
    language: "Bengali",
    conditions: ["Type 2 Diabetes", "Hypertension"],
    targets: { bp_systolic: 130, bp_diastolic: 80, sugar_fasting: 110, sugar_after_meal: 150 },
    familyContact: { name: "Subhash Das", relation: "Husband", phone: "+91 94321 09876" },
    patientConsented: true,
    joinCode: "AD4829",
    doctorId: "demo-doctor",
    demo: true,
    triageColor: "amber",
    triageReason: "Fasting sugar elevated (142 - 164 mg/dL over 14 days) despite regular medication",
    reviewed: false,
    lastVisitDate: getPastDate(30),
    updatedAt: new Date().toISOString(),
  },
  medicines: [
    {
      id: "med-ad-1",
      name: "Metformin",
      dose: "500 mg",
      frequency: "BD",
      timing: "After Breakfast & Dinner",
      rawText: "Metformin 500 mg BD with meals",
      startDate: getPastDate(60),
      prescribedBy: "Dr. B. Sengupta",
    },
    {
      id: "med-ad-2",
      name: "Losartan",
      dose: "50 mg",
      frequency: "OD",
      timing: "8:00 AM (Morning)",
      rawText: "Losartan 50 mg OD morning",
      startDate: getPastDate(60),
      prescribedBy: "Dr. B. Sengupta",
    },
  ],
  doses: Array.from({ length: 35 }).flatMap((_, i) => {
    const daysAgo = 34 - i;
    const date = getPastDate(daysAgo);
    return [
      {
        id: `dose-ad-m-${daysAgo}`,
        medicine: "Losartan 50 mg",
        rawText: "Losartan 50 mg OD morning",
        date,
        timeOfDay: "8:00 AM (Morning)",
        taken: true,
        status: "taken",
        timestamp: getPastTimestamp(daysAgo, "08:15:00"),
      },
      {
        id: `dose-ad-met1-${daysAgo}`,
        medicine: "Metformin 500 mg",
        rawText: "Metformin 500 mg BD with meals",
        date,
        timeOfDay: "8:30 AM (Breakfast)",
        taken: true,
        status: "taken",
        timestamp: getPastTimestamp(daysAgo, "08:45:00"),
      },
      {
        id: `dose-ad-met2-${daysAgo}`,
        medicine: "Metformin 500 mg",
        rawText: "Metformin 500 mg BD with meals",
        date,
        timeOfDay: "8:30 PM (Dinner)",
        taken: ![2, 9, 16, 23, 30].includes(daysAgo),
        status: [2, 9, 16, 23, 30].includes(daysAgo) ? "not_taken" : "taken",
        timestamp: getPastTimestamp(daysAgo, "21:00:00"),
      },
    ];
  }),
  readings: Array.from({ length: 35 }).map((_, i) => {
    const daysAgo = 34 - i;
    return {
      id: `read-ad-${daysAgo}`,
      date: getPastDate(daysAgo),
      timestamp: getPastTimestamp(daysAgo, "07:30:00"),
      bp_systolic: 128 + (i % 6),
      bp_diastolic: 80 + (i % 4),
      sugar_fasting: 142 + (i * 2 % 22),
      sugar_after_meal: 188 + (i * 3 % 26),
      weight_kg: 64.0,
      source: "chat",
    };
  }),
  notes: [
    {
      id: "note-ad-1",
      date: getPastDate(2),
      timestamp: getPastTimestamp(2, "10:00:00"),
      text: "নমস্কার ডাক্তারবাবু, আমি নিয়ম করে মেটফর্মিন খাচ্ছি কিন্তু সুগার এখনও ১৪৫-এর নিচে নামছে না। আমার কি ডোজ বাড়াতে হবে?",
      originalText: "নমস্কার ডাক্তারবাবু, আমি নিয়ম করে মেটফর্মিন খাচ্ছি কিন্তু সুগার এখনও ১৪৫-এর নিচে নামছে না। আমার কি ডোজ বাড়াতে হবে?",
      originalLanguage: "Bengali",
      englishText: "Hello Doctor, I take Metformin regularly but sugar is still not coming below 145. Do I need to increase the dose?",
      extracted: {
        missed_doses: [],
        medicine_not_working: true,
        medicine_not_working_details: "Metformin 500 mg BD - sugar remains above 145",
        side_effects: [],
        symptoms: [],
        question_about_medicine: true,
        language: "Bengali",
      },
      status: "sent_to_doctor",
    },
  ],
  agentLogs: [
    {
      id: "log-ad-1",
      date: getPastDate(2),
      timestamp: getPastTimestamp(2, "10:02:00"),
      whatSaw: "Fasting sugar 148-164 over 14 days with >95% adherence. Patient asked if dose should increase.",
      plan: "1. Reassure in Bengali. 2. Propose review of diabetic regimen to Dr. Sengupta. 3. Zero dosage recommendations.",
      why: "Rule 3.2: AI never suggests, changes, or explains dose. Doctor decision only.",
      whatDid: "Sent fixed reassurance in Bengali. Added card in doctor Approvals queue.",
    },
  ],
  tests: [
    { id: "test-ad-1", name: "HbA1c", date: getPastDate(60), value: "7.9", unit: "%", normalRange: "< 7.0", status: "abnormal", isAbnormal: true },
    { id: "test-ad-2", name: "Serum Creatinine", date: getPastDate(60), value: "0.8", unit: "mg/dL", normalRange: "0.7 - 1.3", status: "normal" },
    { id: "test-ad-3", name: "Lipid Profile (LDL)", date: getPastDate(60), value: "96", unit: "mg/dL", normalRange: "< 100", status: "normal" },
  ],
  medChanges: [],
};

// 3. Sunita Devi (55, Type 2 Diabetes, Hindi)
export const sunitaDevi: {
  patient: Patient;
  medicines: Medicine[];
  doses: DoseRecord[];
  readings: Reading[];
  notes: PatientNote[];
  agentLogs: AgentLogEntry[];
  tests: LabTest[];
  medChanges: MedChange[];
} = {
  patient: {
    id: "pat-sunita-devi",
    name: "Sunita Devi",
    age: 55,
    gender: "Female",
    language: "Hindi",
    conditions: ["Type 2 Diabetes"],
    targets: { sugar_fasting: 110, sugar_after_meal: 140 },
    familyContact: { name: "Pooja Devi", relation: "Daughter", phone: "+91 91234 56789" },
    patientConsented: true,
    joinCode: "SD5514",
    doctorId: "demo-doctor",
    demo: true,
    triageColor: "amber",
    triageReason: "Severe abdominal pain reported (\"bahut pet dard\") · CareLoop safety rule",
    reviewed: false,
    lastVisitDate: getPastDate(20),
    updatedAt: new Date().toISOString(),
  },
  medicines: [
    {
      id: "med-sd-1",
      name: "Glimepiride",
      dose: "1 mg",
      frequency: "OD",
      timing: "8:00 AM (Before Breakfast)",
      rawText: "Glimepiride 1 mg OD before breakfast",
      startDate: getPastDate(90),
      prescribedBy: "Dr. R. Mishra",
    },
    {
      id: "med-sd-2",
      name: "Metformin",
      dose: "1000 mg",
      frequency: "OD",
      timing: "8:30 PM (Dinner)",
      rawText: "Metformin 1000 mg OD dinner",
      startDate: getPastDate(90),
      prescribedBy: "Dr. R. Mishra",
    },
  ],
  doses: Array.from({ length: 35 }).flatMap((_, i) => {
    const daysAgo = 34 - i;
    const date = getPastDate(daysAgo);
    return [
      {
        id: `dose-sd-g-${daysAgo}`,
        medicine: "Glimepiride 1 mg",
        rawText: "Glimepiride 1 mg OD before breakfast",
        date,
        timeOfDay: "8:00 AM (Before Breakfast)",
        taken: true,
        status: "taken",
        timestamp: getPastTimestamp(daysAgo, "07:55:00"),
      },
      {
        id: `dose-sd-m-${daysAgo}`,
        medicine: "Metformin 1000 mg",
        rawText: "Metformin 1000 mg OD dinner",
        date,
        timeOfDay: "8:30 PM (Dinner)",
        taken: ![1, 3, 5, 10, 16, 22].includes(daysAgo),
        status: [1, 3, 5, 10, 16, 22].includes(daysAgo) ? "not_taken" : "taken",
        timestamp: getPastTimestamp(daysAgo, "20:45:00"),
      },
    ];
  }),
  readings: Array.from({ length: 35 }).map((_, i) => {
    const daysAgo = 34 - i;
    return {
      id: `read-sd-${daysAgo}`,
      date: getPastDate(daysAgo),
      timestamp: getPastTimestamp(daysAgo, "08:15:00"),
      sugar_fasting: 98 + (i % 8),
      sugar_after_meal: 128 + (i % 10),
      weight_kg: 59.2,
      source: "chat",
    };
  }),
  notes: [
    {
      id: "note-sd-1",
      date: getPastDate(0),
      timestamp: getPastTimestamp(0, "09:00:00"),
      text: "डॉक्टर साहब, बहुत पेट दर्द हो रहा है।",
      originalText: "डॉक्टर साहब, बहुत पेट दर्द हो रहा है।",
      originalLanguage: "Hindi",
      englishText: "Doctor, I am having severe abdominal pain.",
      extracted: {
        missed_doses: [],
        medicine_not_working: false,
        side_effects: [],
        symptoms: ["severe abdominal pain"],
        question_about_medicine: false,
        language: "Hindi",
      },
      status: "sent_to_doctor",
    },
  ],
  agentLogs: [
    {
      id: "log-sd-1",
      date: getPastDate(1),
      timestamp: getPastTimestamp(1, "09:00:00"),
      whatSaw: "Fasting sugar 104, post-meal 132. 100% doses taken on time over 14 days.",
      plan: "1. No action needed. Maintain routine follow-up.",
      why: "Readings on target, zero missed doses.",
      whatDid: "Logged stable compliance. Set triage green.",
    },
  ],
  tests: [
    { id: "test-sd-1", name: "HbA1c", date: getPastDate(150), value: "8.2", unit: "%", normalRange: "< 7.0", status: "abnormal", isAbnormal: true },
    { id: "test-sd-2", name: "Lipid Profile", date: getPastDate(400), value: "LDL 138", unit: "mg/dL", normalRange: "< 100", status: "abnormal", isAbnormal: true },
    { id: "test-sd-3", name: "Creatinine with eGFR", date: getPastDate(390), value: "0.9", unit: "mg/dL", normalRange: "0.7 - 1.3", status: "normal" },
  ],
  medChanges: [],
};

// 4. Mohammed Iqbal (67, Heart Failure, Hindi & English)
export const mohammedIqbal: {
  patient: Patient;
  medicines: Medicine[];
  doses: DoseRecord[];
  readings: Reading[];
  notes: PatientNote[];
  agentLogs: AgentLogEntry[];
  tests: LabTest[];
  medChanges: MedChange[];
} = {
  patient: {
    id: "pat-mohammed-iqbal",
    name: "Mohammed Iqbal",
    age: 67,
    gender: "Male",
    language: "English",
    conditions: ["Heart Failure (HFrEF)", "Hypertension"],
    targets: { bp_systolic: 120, bp_diastolic: 80, weight_kg: 74.0 },
    familyContact: { name: "Zainab Iqbal", relation: "Wife", phone: "+91 98111 22233" },
    patientConsented: true,
    joinCode: "MI6793",
    doctorId: "demo-doctor",
    demo: true,
    triageColor: "red",
    triageReason: "Severe pedal edema / leg swelling in heart failure · ESC 2021 Heart Failure + 2023 update",
    reviewed: false,
    lastVisitDate: getPastDate(14),
    updatedAt: new Date().toISOString(),
  },
  medicines: [
    {
      id: "med-mi-1",
      name: "Torsemide",
      dose: "10 mg",
      frequency: "OD",
      timing: "8:00 AM (Morning)",
      rawText: "Torsemide 10 mg OD morning",
      startDate: getPastDate(40),
      prescribedBy: "Dr. K. Nair",
    },
    {
      id: "med-mi-2",
      name: "Sacubitril/Valsartan",
      dose: "50 mg",
      frequency: "BD",
      timing: "Morning & Night",
      rawText: "Sacubitril/Valsartan 50 mg BD morning and night",
      startDate: getPastDate(10),
      prescribedBy: "Dr. K. Nair",
    },
    {
      id: "med-mi-3",
      name: "Bisoprolol",
      dose: "2.5 mg",
      frequency: "OD",
      timing: "8:00 AM (Morning)",
      rawText: "Bisoprolol 2.5 mg OD morning",
      startDate: getPastDate(40),
      prescribedBy: "Dr. K. Nair",
    },
  ],
  doses: Array.from({ length: 35 }).flatMap((_, i) => {
    const daysAgo = 34 - i;
    const date = getPastDate(daysAgo);
    return [
      {
        id: `dose-mi-t-${daysAgo}`,
        medicine: "Torsemide 10 mg",
        rawText: "Torsemide 10 mg OD morning",
        date,
        timeOfDay: "8:00 AM (Morning)",
        taken: ![1, 2, 8, 15, 23].includes(daysAgo),
        status: [1, 2, 8, 15, 23].includes(daysAgo) ? "not_taken" : "taken",
        timestamp: getPastTimestamp(daysAgo, "08:10:00"),
      },
      {
        id: `dose-mi-sv1-${daysAgo}`,
        medicine: "Sacubitril/Valsartan 50 mg",
        rawText: "Sacubitril/Valsartan 50 mg BD morning and night",
        date,
        timeOfDay: "8:00 AM (Morning)",
        taken: true,
        status: "taken",
        timestamp: getPastTimestamp(daysAgo, "08:10:00"),
      },
      {
        id: `dose-mi-sv2-${daysAgo}`,
        medicine: "Sacubitril/Valsartan 50 mg",
        rawText: "Sacubitril/Valsartan 50 mg BD morning and night",
        date,
        timeOfDay: "9:00 PM (Night)",
        taken: true,
        status: "taken",
        timestamp: getPastTimestamp(daysAgo, "21:15:00"),
      },
    ];
  }),
  readings: Array.from({ length: 35 }).map((_, i) => {
    const daysAgo = 34 - i;
    // Rapid weight gain in the last 3-4 days: 74kg -> 74.4 -> 74.9 -> 75.8 -> 76.8 kg
    let weight = 74.0;
    let symptoms: string[] = [];
    if (daysAgo === 3) {
      weight = 74.4;
    } else if (daysAgo === 2) {
      weight = 74.9;
    } else if (daysAgo === 1) {
      weight = 75.8;
      symptoms = ["Mild swelling in ankles"];
    } else if (daysAgo === 0) {
      weight = 76.8;
      symptoms = ["Swollen ankles and mild breathlessness on climbing stairs"];
    }
    return {
      id: `read-mi-${daysAgo}`,
      date: getPastDate(daysAgo),
      timestamp: getPastTimestamp(daysAgo, "08:00:00"),
      bp_systolic: 118 + (i % 6),
      bp_diastolic: 76 + (i % 4),
      weight_kg: weight,
      symptoms,
      source: "chat",
    };
  }),
  notes: [
    {
      id: "note-mi-2",
      date: getPastDate(0),
      timestamp: getPastTimestamp(0, "08:15:00"),
      text: "mla khup severe pedal edema jhala ahe",
      originalText: "mla khup severe pedal edema jhala ahe",
      originalLanguage: "Marathi",
      englishText: "I have developed very severe pedal edema (leg swelling).",
      extracted: {
        missed_doses: [],
        medicine_not_working: false,
        side_effects: [],
        symptoms: ["severe pedal edema", "leg swelling"],
        question_about_medicine: false,
        language: "Marathi",
      },
      status: "sent_to_doctor",
    },
    {
      id: "note-mi-1",
      date: getPastDate(0),
      timestamp: getPastTimestamp(0, "08:30:00"),
      text: "Doctor, my weight jumped from 74 kg to nearly 77 kg in the past 3 days and my ankles feel tight and swollen. Should I double my water pill today?",
      extracted: {
        missed_doses: [],
        medicine_not_working: false,
        side_effects: [],
        symptoms: ["Weight gain +2.8kg in 3 days", "Bilateral ankle swelling", "Exertional breathlessness"],
        question_about_medicine: true,
        language: "English",
      },
      status: "sent_to_doctor",
    },
  ],
  agentLogs: [
    {
      id: "log-mi-1",
      date: getPastDate(0),
      timestamp: getPastTimestamp(0, "08:32:00"),
      whatSaw: "Weight 76.8 kg (+2.8 kg over 3 days baseline 74.0 kg). Patient asked if should double Torsemide.",
      plan: "1. Acknowledge note. 2. Create urgent alert card for Dr. Nair. 3. Plain code rule flags RED triage.",
      why: "Rule 3.2: AI never suggests dose changes. Weight gain >2kg in 3 days in heart failure requires urgent doctor review.",
      whatDid: "Sent fixed reassurance. Dispatched urgent approval card to Dr. Nair.",
    },
  ],
  tests: [
    { id: "test-mi-potassium", name: "Serum Potassium", date: getPastDate(2), value: "5.4", unit: "mmol/L", normalRange: "3.5 - 5.0", status: "abnormal", isAbnormal: true },
    { id: "test-mi-creatinine", name: "Serum Creatinine", date: getPastDate(2), value: "1.4", unit: "mg/dL", normalRange: "0.7 - 1.3", status: "abnormal", isAbnormal: true },
    { id: "test-mi-1", name: "NT-proBNP", date: getPastDate(14), value: "1450", unit: "pg/mL", normalRange: "< 300", status: "abnormal", isAbnormal: true },
    { id: "test-mi-ecg", name: "12-Lead ECG", date: getPastDate(30), value: "Sinus rhythm, anterior Q waves", unit: "report", normalRange: "Normal sinus rhythm" },
  ],
  medChanges: [],
};

// 5. Priya Sharma (58, Chronic Kidney Disease Stage 3 & Hypertension, English)
export const priyaSharma: {
  patient: Patient;
  medicines: Medicine[];
  doses: DoseRecord[];
  readings: Reading[];
  notes: PatientNote[];
  agentLogs: AgentLogEntry[];
  tests: LabTest[];
  medChanges: MedChange[];
} = {
  patient: {
    id: "pat-priya-sharma",
    name: "Priya Sharma",
    age: 58,
    gender: "Female",
    language: "English",
    conditions: ["CKD Stage 3", "Hypertension"],
    targets: { bp_systolic: 130, bp_diastolic: 80 },
    familyContact: { name: "Anil Sharma", relation: "Brother", phone: "+91 97654 32109" },
    patientConsented: true,
    joinCode: "PS5842",
    doctorId: "demo-doctor",
    demo: true,
    triageColor: "green",
    triageReason: "Blood pressure 126/80 on target; stable weight and medication adherence",
    reviewed: false,
    lastVisitDate: getPastDate(21),
    updatedAt: new Date().toISOString(),
  },
  medicines: [
    {
      id: "med-ps-1",
      name: "Torsemide",
      dose: "20 mg",
      frequency: "OD",
      timing: "8:00 AM (Morning)",
      rawText: "Torsemide 20 mg OD morning",
      startDate: getPastDate(90),
      prescribedBy: "Dr. S. Mehta",
    },
    {
      id: "med-ps-2",
      name: "Sodium Bicarbonate",
      dose: "500 mg",
      frequency: "TDS",
      timing: "After Meals (Breakfast, Lunch, Dinner)",
      rawText: "Sodium Bicarbonate 500 mg TDS",
      startDate: getPastDate(90),
      prescribedBy: "Dr. S. Mehta",
    },
    {
      id: "med-ps-3",
      name: "Nifedipine Retard",
      dose: "20 mg",
      frequency: "BD",
      timing: "8:00 AM & 8:00 PM",
      rawText: "Nifedipine Retard 20 mg BD",
      startDate: getPastDate(90),
      prescribedBy: "Dr. S. Mehta",
    },
  ],
  doses: Array.from({ length: 35 }).flatMap((_, i) => {
    const daysAgo = 34 - i;
    const date = getPastDate(daysAgo);
    return [
      {
        id: `dose-ps-t-${daysAgo}`,
        medicine: "Torsemide 20 mg",
        rawText: "Torsemide 20 mg OD morning",
        date,
        timeOfDay: "8:00 AM (Morning)",
        taken: true,
        status: "taken",
        timestamp: getPastTimestamp(daysAgo, "08:05:00"),
      },
      {
        id: `dose-ps-n1-${daysAgo}`,
        medicine: "Nifedipine Retard 20 mg",
        rawText: "Nifedipine Retard 20 mg BD",
        date,
        timeOfDay: "8:00 AM (Morning)",
        taken: true,
        status: "taken",
        timestamp: getPastTimestamp(daysAgo, "08:05:00"),
      },
      {
        id: `dose-ps-n2-${daysAgo}`,
        medicine: "Nifedipine Retard 20 mg",
        rawText: "Nifedipine Retard 20 mg BD",
        date,
        timeOfDay: "8:00 PM (Evening)",
        taken: true,
        status: "taken",
        timestamp: getPastTimestamp(daysAgo, "20:10:00"),
      },
    ];
  }),
  readings: Array.from({ length: 35 }).map((_, i) => {
    const daysAgo = 34 - i;
    return {
      id: `read-ps-${daysAgo}`,
      date: getPastDate(daysAgo),
      timestamp: getPastTimestamp(daysAgo, "08:15:00"),
      bp_systolic: 124 + (i % 4),
      bp_diastolic: 76 + (i % 3),
      weight_kg: 62.1,
      source: "chat",
    };
  }),
  notes: [],
  agentLogs: [
    {
      id: "log-ps-1",
      date: getPastDate(1),
      timestamp: getPastTimestamp(1, "09:00:00"),
      whatSaw: "BP 126/80 on target. Serum creatinine stable at 1.8 mg/dL (eGFR 42). Full compliance.",
      plan: "1. Log regular progress.",
      why: "Stable chronic kidney disease follow-up.",
      whatDid: "Maintained green status. No intervention required.",
    },
  ],
  tests: [
    { id: "test-ps-lipid", name: "Lipid Profile", date: getPastDate(21), value: "LDL 82", unit: "mg/dL", normalRange: "< 100", status: "normal", isAbnormal: false },
    { id: "test-ps-1", name: "eGFR", date: getPastDate(21), value: "62", unit: "mL/min/1.73m²", normalRange: "> 60", status: "normal" },
    { id: "test-ps-2", name: "Serum Creatinine", date: getPastDate(21), value: "0.8", unit: "mg/dL", normalRange: "0.6 - 1.1", status: "normal" },
    { id: "test-ps-3", name: "Serum Potassium", date: getPastDate(21), value: "4.3", unit: "mEq/L", normalRange: "3.5 - 5.0", status: "normal" },
    { id: "test-ps-ecg", name: "12-Lead ECG", date: getPastDate(28), value: "Normal sinus rhythm", unit: "report", normalRange: "Normal sinus rhythm", status: "normal" },
  ],
  medChanges: [],
};

// Initial Seed Approvals Queue
export const seedApprovals: ApprovalCard[] = [
  {
    id: "appr-mi-1",
    patientId: mohammedIqbal.patient.id,
    patientName: mohammedIqbal.patient.name,
    tool: "alert_doctor",
    details: {
      reason: "Sudden weight gain +2.8 kg in 3 days; swollen ankles and exertional breathlessness in heart failure patient.",
      severity: "urgent",
      action: "Review diuretic dosage and request urgent in-clinic evaluation.",
    },
    patientWords: "Doctor, my weight jumped from 74 kg to nearly 77 kg in the past 3 days and my ankles feel tight and swollen. Should I double my water pill today?",
    status: "pending",
    demo: true,
    createdAt: Date.now() - 3600 * 1000 * 3, // 3 hours ago
  },
  {
    id: "appr-rk-1",
    patientId: rameshKumar.patient.id,
    patientName: rameshKumar.patient.name,
    tool: "patient_note",
    details: {
      reason: "Patient reports missing evening Amlodipine 4 of last 7 days due to work; asks if morning dosing or combining is permitted.",
      severity: "moderate",
      action: "Clarify timing of Amlodipine or consider morning single-pill combination.",
    },
    patientWords: "Doctor, after having dinner at night, I often forget Amlodipine due to being busy with work. Can I take both together in the morning?",
    patientWordsOriginal: "डॉक्टर साहब, रात को खाना खाने के बाद काम में व्यस्त रहने से कई बार एमलोडिपिन भूल जाता हूँ। क्या सुबह दोनों साथ ले सकता हूँ?",
    originalLanguage: "Hindi",
    englishText: "Doctor, after having dinner at night, I often forget Amlodipine due to being busy with work. Can I take both together in the morning?",
    status: "pending",
    demo: true,
    createdAt: Date.now() - 3600 * 1000 * 26, // 26 hours ago (> 24h old, pins at top!)
  },
  {
    id: "appr-ad-1",
    patientId: anjaliDas.patient.id,
    patientName: anjaliDas.patient.name,
    tool: "propose_to_doctor",
    details: {
      reason: "Fasting sugars consistently 142 - 164 mg/dL over past 14 days despite 95%+ Metformin adherence.",
      severity: "moderate",
      action: "Review anti-hyperglycemic regimen at next visit.",
    },
    patientWords: "Hello Doctor, I take Metformin regularly but sugar is still not coming below 145. Do I need to increase the dose?",
    patientWordsOriginal: "নমস্কার ডাক্তারবাবু, আমি নিয়ম করে মেটফর্মিন খাচ্ছি কিন্তু সুগার এখনও ১৪৫-এর নিচে নামছে না। আমার কি ডোজ বাড়াতে হবে?",
    originalLanguage: "Bengali",
    englishText: "Hello Doctor, I take Metformin regularly but sugar is still not coming below 145. Do I need to increase the dose?",
    status: "pending",
    demo: true,
    createdAt: Date.now() - 3600 * 1000 * 8, // 8 hours ago
  },
];

export const allSeedPatients = [
  rameshKumar,
  anjaliDas,
  sunitaDevi,
  mohammedIqbal,
  priyaSharma,
];
