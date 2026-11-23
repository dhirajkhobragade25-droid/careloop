import { NextRequest, NextResponse } from "next/server";
import { doc, collection, getDocs, setDoc } from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  safeServerError,
} from "@/lib/api-security";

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

export async function POST(req: NextRequest) {
  try {
    // 1. Verify Auth: demo doctor only, demo data only
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor"],
      requireDemoDoctor: true,
    });
    if (!auth.success) return auth.response;

    // 2. Per-user rate limit stored in Firestore: 10 per day (86400s)
    const rateCheck = await checkRateLimitFirestore(`demo_reset_${auth.user.uid}`, 10, 86400);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    const db = getFirebaseDb();

    // The 5 demo patients
    const patients = [
      {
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
          { id: "med-rk-1", name: "Telmisartan", dose: "40 mg", frequency: "OD", timing: "7:00 AM (Morning)", rawText: "Telmisartan 40 mg OD 7 am", startDate: getPastDate(45), prescribedBy: "Dr. A. Verma" },
          { id: "med-rk-2", name: "Amlodipine", dose: "5 mg", frequency: "OD", timing: "8:00 PM (Dinner)", rawText: "Amlodipine 5 mg OD at dinner", startDate: getPastDate(45), prescribedBy: "Dr. A. Verma" }
        ],
        notes: [
          {
            id: "note-rk-1",
            date: getPastDate(1),
            timestamp: getPastTimestamp(1, "21:00:00"),
            text: "डॉक्टर साहब, रात को खाना खाने के बाद काम में व्यस्त रहने से कई बार एमलोडिपिन भूल जाता हूँ। क्या सुबह दोनों साथ ले सकता हूँ?",
            originalText: "डॉक्टर साहब, रात को खाना खाने के बाद काम में व्यस्त रहने से कई बार एमलोडिपिन भूल जाता हूँ। क्या सुबह दोनों साथ ले सकता हूँ?",
            originalLanguage: "Hindi",
            englishText: "Doctor, after having dinner at night, I often forget Amlodipine due to being busy with work. Can I take both together in the morning?",
            extracted: { missed_doses: [{ medicine: "Amlodipine 5 mg", time: "Dinner" }], medicine_not_working: false, side_effects: [], symptoms: [], question_about_medicine: true, language: "Hindi" },
            status: "sent_to_doctor",
          }
        ],
        tests: [
          { id: "test-rk-1", name: "Serum Creatinine", date: getPastDate(45), value: "0.9", unit: "mg/dL", normalRange: "0.7 - 1.2", status: "normal" },
          { id: "test-rk-2", name: "Serum Potassium", date: getPastDate(45), value: "4.4", unit: "mEq/L", normalRange: "3.5 - 5.0", status: "normal" },
          { id: "test-rk-3", name: "12-Lead ECG", date: getPastDate(60), value: "Normal sinus rhythm", unit: "report", normalRange: "Normal sinus rhythm", status: "normal" },
          { id: "test-rk-4", name: "Urine Albumin-Creatinine Ratio (uACR)", date: getPastDate(420), value: "18", unit: "mg/g", normalRange: "< 30", status: "normal" },
        ],
        reports: [
          {
            id: "rep-rk-kft",
            type: "LAB_PANELS",
            title: "KFT / RFT Lab Panel",
            date: getPastDate(14),
            fileName: "kft-scan.jpg",
            fileType: "image",
            fileSizeKb: 124,
            labParameters: [
              { parameter: "Serum Creatinine", value: "0.9", unit: "mg/dL", normalRange: "0.7 - 1.2", status: "normal", isAbnormal: false, date: getPastDate(14), panelName: "KFT" },
              { parameter: "Serum Potassium", value: "4.4", unit: "mEq/L", normalRange: "3.5 - 5.0", status: "normal", isAbnormal: false, date: getPastDate(14), panelName: "KFT" },
              { parameter: "Blood Urea Nitrogen (BUN)", value: "14", unit: "mg/dL", normalRange: "7 - 20", status: "normal", isAbnormal: false, date: getPastDate(14), panelName: "KFT" }
            ]
          },
          {
            id: "rep-rk-kft-dup",
            type: "LAB_PANELS",
            title: "KFT / RFT Lab Panel",
            date: getPastDate(14),
            fileName: "kft-scan-copy.jpg",
            fileType: "image",
            fileSizeKb: 122,
            isDuplicate: true,
            labParameters: [
              { parameter: "Serum Creatinine", value: "0.9", unit: "mg/dL", normalRange: "0.7 - 1.2", status: "normal", isAbnormal: false, date: getPastDate(14), panelName: "KFT" },
              { parameter: "Serum Potassium", value: "4.4", unit: "mEq/L", normalRange: "3.5 - 5.0", status: "normal", isAbnormal: false, date: getPastDate(14), panelName: "KFT" },
              { parameter: "Blood Urea Nitrogen (BUN)", value: "14", unit: "mg/dL", normalRange: "7 - 20", status: "normal", isAbnormal: false, date: getPastDate(14), panelName: "KFT" }
            ]
          },
          {
            id: "rep-rk-ecg",
            type: "IMAGING",
            title: "12-Lead ECG",
            date: getPastDate(14),
            fileName: "ecg-trace.jpg",
            fileType: "image",
            fileSizeKb: 148,
            imaging: {
              modality: "ECG",
              bodyPart: "Heart",
              date: getPastDate(14),
              impression: "Normal sinus rhythm, heart rate 72 bpm, no ST-T abnormalities."
            }
          },
          {
            id: "rep-rk-hba1c-1",
            type: "LAB_PANELS",
            title: "HbA1c Lab Report",
            date: getPastDate(45),
            fileName: "hba1c-oct.pdf",
            fileType: "pdf",
            fileSizeKb: 85,
            labParameters: [
              { parameter: "HbA1c", value: "6.8", unit: "%", normalRange: "< 5.7", status: "high", isAbnormal: true, date: getPastDate(45), panelName: "HbA1c" }
            ]
          },
          {
            id: "rep-rk-hba1c-2",
            type: "LAB_PANELS",
            title: "HbA1c Lab Report",
            date: getPastDate(15),
            fileName: "hba1c-nov.pdf",
            fileType: "pdf",
            fileSizeKb: 82,
            labParameters: [
              { parameter: "HbA1c", value: "6.7", unit: "%", normalRange: "< 5.7", status: "high", isAbnormal: true, date: getPastDate(15), panelName: "HbA1c" }
            ]
          }
        ]
      },
      {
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
          triageColor: "red",
          triageReason: "Emergency red flag: severe shortness of breath with orthopnea (RED-BREATHING)",
          reviewed: false,
          lastVisitDate: getPastDate(30),
          updatedAt: new Date().toISOString(),
        },
        medicines: [
          { id: "med-ad-1", name: "Metformin", dose: "500 mg", frequency: "BD", timing: "After Breakfast & Dinner", rawText: "Metformin 500 mg BD with meals", startDate: getPastDate(60), prescribedBy: "Dr. B. Sengupta" },
          { id: "med-ad-2", name: "Losartan", dose: "50 mg", frequency: "OD", timing: "8:00 AM (Morning)", rawText: "Losartan 50 mg OD morning", startDate: getPastDate(60), prescribedBy: "Dr. B. Sengupta" }
        ],
        notes: [
          {
            id: "note-ad-emergency",
            date: getPastDate(0),
            timestamp: getPastTimestamp(0, "09:00:00"),
            text: "severe shortness of breath with orthopnea",
            originalText: "severe shortness of breath with orthopnea",
            originalLanguage: "English",
            englishText: "severe shortness of breath with orthopnea",
            extracted: { missed_doses: [], medicine_not_working: false, side_effects: [], symptoms: ["severe shortness of breath with orthopnea"], question_about_medicine: false, language: "English" },
            status: "sent_to_doctor",
          },
          {
            id: "note-ad-1",
            date: getPastDate(2),
            timestamp: getPastTimestamp(2, "10:00:00"),
            text: "নমস্কার ডাক্তারবাবু, আমি নিয়ম করে মেটফর্মিন খাচ্ছি কিন্তু সুগার এখনও ১৪৫-এর নিচে নামছে না। আমার কি ডোজ বাড়াতে হবে?",
            originalText: "নমস্কার ডাক্তারবাবু, আমি নিয়ম করে মেটফর্মিন খাচ্ছি কিন্তু সুগার এখনও ১৪৫-এর নিচে নামছে না। আমার কি ডোজ বাড়াতে হবে?",
            originalLanguage: "Bengali",
            englishText: "Hello Doctor, I take Metformin regularly but sugar is still not coming below 145. Do I need to increase the dose?",
            extracted: { missed_doses: [], medicine_not_working: true, medicine_not_working_details: "Metformin 500 mg BD - sugar remains above 145", side_effects: [], symptoms: [], question_about_medicine: true, language: "Bengali" },
            status: "sent_to_doctor",
          }
        ],
        tests: [
          { id: "test-ad-1", name: "HbA1c", date: getPastDate(60), value: "7.9", unit: "%", normalRange: "< 7.0", status: "abnormal", isAbnormal: true },
          { id: "test-ad-2", name: "Serum Creatinine", date: getPastDate(60), value: "0.8", unit: "mg/dL", normalRange: "0.7 - 1.3", status: "normal" },
          { id: "test-ad-3", name: "Lipid Profile (LDL)", date: getPastDate(60), value: "96", unit: "mg/dL", normalRange: "< 100", status: "normal" },
          { id: "test-ad-prev-hb", name: "Hemoglobin", date: getPastDate(30), value: "10.1", unit: "g/dL", normalRange: "12.0 - 15.0", status: "abnormal", isAbnormal: true },
        ],
        reports: [
          {
            id: "rep-ad-cbc",
            type: "LAB_PANELS",
            title: "Complete Blood Count (CBC)",
            date: getPastDate(5),
            fileName: "cbc-report.pdf",
            fileType: "pdf",
            fileSizeKb: 135,
            labParameters: [
              { parameter: "Hb", value: "9.2", unit: "g/dL", normalRange: "12.0 - 15.0", status: "low", isAbnormal: true, date: getPastDate(5), panelName: "CBC" },
              { parameter: "MCV", value: "72", unit: "fL", normalRange: "80 - 100", status: "low", isAbnormal: true, date: getPastDate(5), panelName: "CBC" },
              { parameter: "TLC", value: "6,800", unit: "/uL", normalRange: "4,000 - 11,000", status: "normal", isAbnormal: false, date: getPastDate(5), panelName: "CBC" },
              { parameter: "Platelet Count", value: "220,000", unit: "/uL", normalRange: "150,000 - 450,000", status: "normal", isAbnormal: false, date: getPastDate(5), panelName: "CBC" }
            ]
          },
          {
            id: "rep-ad-lft",
            type: "LAB_PANELS",
            title: "Liver Function Test (LFT)",
            date: getPastDate(5),
            fileName: "lft-scan.jpg",
            fileType: "image",
            fileSizeKb: 142,
            labParameters: [
              { parameter: "Total Bilirubin", value: "0.8", unit: "mg/dL", normalRange: "0.2 - 1.2", status: "normal", isAbnormal: false, date: getPastDate(5), panelName: "LFT" },
              { parameter: "SGOT (AST)", value: "24", unit: "U/L", normalRange: "10 - 40", status: "normal", isAbnormal: false, date: getPastDate(5), panelName: "LFT" },
              { parameter: "SGPT (ALT)", value: "28", unit: "U/L", normalRange: "7 - 56", status: "normal", isAbnormal: false, date: getPastDate(5), panelName: "LFT" },
              { parameter: "Alkaline Phosphatase (ALP)", value: "85", unit: "U/L", normalRange: "44 - 147", status: "normal", isAbnormal: false, date: getPastDate(5), panelName: "LFT" }
            ]
          },
          {
            id: "rep-ad-usg",
            type: "IMAGING",
            title: "USG Abdomen",
            date: getPastDate(5),
            fileName: "usg-abdomen.jpg",
            fileType: "image",
            fileSizeKb: 165,
            imaging: {
              modality: "USG",
              bodyPart: "Abdomen",
              date: getPastDate(5),
              impression: "Grade 1 fatty infiltration of liver. Gallbladder, kidneys and spleen unremarkable."
            }
          },
          {
            id: "rep-ad-rx",
            type: "PRESCRIPTIONS",
            title: "Prescription Slip (Clinic Visit)",
            date: getPastDate(4),
            fileName: "rx-slip.jpg",
            fileType: "image",
            fileSizeKb: 110,
            prescription: {
              date: getPastDate(4),
              doctorName: "Dr. B. Sengupta",
              medicines: [
                { name: "Metformin", dose: "1000 mg", frequency: "BD", timing: "After Meals", rawText: "Metformin 1000 mg BD" },
                { name: "Losartan", dose: "50 mg", frequency: "OD", timing: "Morning", rawText: "Losartan 50 mg OD" }
              ]
            }
          }
        ]
      },
      {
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
          triageColor: "green",
          triageReason: "All fasting and post-meal sugars within target; 100% medication compliance",
          reviewed: true,
          lastVisitDate: getPastDate(20),
          updatedAt: new Date().toISOString(),
        },
        medicines: [
          { id: "med-sd-1", name: "Glimepiride", dose: "1 mg", frequency: "OD", timing: "8:00 AM (Before Breakfast)", rawText: "Glimepiride 1 mg OD before breakfast", startDate: getPastDate(90), prescribedBy: "Dr. R. Mishra" },
          { id: "med-sd-2", name: "Metformin", dose: "1000 mg", frequency: "OD", timing: "8:30 PM (Dinner)", rawText: "Metformin 1000 mg OD dinner", startDate: getPastDate(90), prescribedBy: "Dr. R. Mishra" }
        ],
        notes: [],
        tests: [
          { id: "test-sd-1", name: "HbA1c", date: getPastDate(150), value: "8.2", unit: "%", normalRange: "< 7.0", status: "abnormal", isAbnormal: true },
          { id: "test-sd-2", name: "Lipid Profile", date: getPastDate(400), value: "LDL 138", unit: "mg/dL", normalRange: "< 100", status: "abnormal", isAbnormal: true },
          { id: "test-sd-3", name: "Creatinine with eGFR", date: getPastDate(390), value: "0.9", unit: "mg/dL", normalRange: "0.7 - 1.3", status: "normal" },
        ],
        reports: [
          {
            id: "rep-sd-ugie",
            type: "PROCEDURES",
            title: "Upper GI Endoscopy (UGIE)",
            date: getPastDate(12),
            fileName: "ugie-report.pdf",
            fileType: "pdf",
            fileSizeKb: 145,
            procedure: {
              procedureName: "UGI Endoscopy",
              date: getPastDate(12),
              findings: "Mucosa of esophagus and stomach visualized. Mild antral erythema observed.",
              impression: "Mild antral erythema suggestive of gastritis. No ulcer or active bleeding."
            }
          },
          {
            id: "rep-sd-hpe",
            type: "PATHOLOGY",
            title: "Gastric Antral Biopsy HPE",
            date: getPastDate(8),
            fileName: "biopsy-hpe.jpg",
            fileType: "image",
            fileSizeKb: 130,
            pathology: {
              testType: "Biopsy HPE",
              date: getPastDate(8),
              specimen: "Antral Gastric Mucosa",
              finalDiagnosis: "Chronic superficial non-specific gastritis. Negative for H. pylori and malignancy."
            }
          }
        ]
      },
      {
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
          triageReason: "Weight increased 2.8 kg in 3 days (fluid overload risk); new bilateral ankle swelling reported",
          reviewed: false,
          lastVisitDate: getPastDate(14),
          updatedAt: new Date().toISOString(),
        },
        medicines: [
          { id: "med-mi-1", name: "Torsemide", dose: "10 mg", frequency: "OD", timing: "8:00 AM (Morning)", rawText: "Torsemide 10 mg OD morning", startDate: getPastDate(40), prescribedBy: "Dr. K. Nair" },
          { id: "med-mi-2", name: "Sacubitril/Valsartan", dose: "50 mg", frequency: "BD", timing: "Morning & Night", rawText: "Sacubitril/Valsartan 50 mg BD morning and night", startDate: getPastDate(10), prescribedBy: "Dr. K. Nair" },
          { id: "med-mi-3", name: "Bisoprolol", dose: "2.5 mg", frequency: "OD", timing: "8:00 AM (Morning)", rawText: "Bisoprolol 2.5 mg OD morning", startDate: getPastDate(40), prescribedBy: "Dr. K. Nair" }
        ],
        notes: [
          {
            id: "note-mi-1",
            date: getPastDate(0),
            timestamp: getPastTimestamp(0, "08:30:00"),
            text: "Doctor, my weight jumped from 74 kg to nearly 77 kg in the past 3 days and my ankles feel tight and swollen. Should I double my water pill today?",
            extracted: { missed_doses: [], medicine_not_working: false, side_effects: [], symptoms: ["Weight gain +2.8kg in 3 days", "Bilateral ankle swelling"], question_about_medicine: true, language: "English" },
            status: "sent_to_doctor",
          }
        ],
        tests: [
          { id: "test-mi-potassium", name: "Serum Potassium", date: getPastDate(2), value: "5.4", unit: "mmol/L", normalRange: "3.5 - 5.0", status: "abnormal", isAbnormal: true },
          { id: "test-mi-creatinine", name: "Serum Creatinine", date: getPastDate(2), value: "1.4", unit: "mg/dL", normalRange: "0.7 - 1.3", status: "abnormal", isAbnormal: true },
          { id: "test-mi-1", name: "NT-proBNP", date: getPastDate(14), value: "1450", unit: "pg/mL", normalRange: "< 300", status: "abnormal", isAbnormal: true },
          { id: "test-mi-ecg", name: "12-Lead ECG", date: getPastDate(30), value: "Sinus rhythm, anterior Q waves", unit: "report", normalRange: "Normal sinus rhythm" },
        ],
        reports: [
          {
            id: "rep-mi-echo",
            type: "IMAGING",
            title: "2D Echocardiogram",
            date: getPastDate(3),
            fileName: "2d-echo.pdf",
            fileType: "pdf",
            fileSizeKb: 155,
            imaging: {
              modality: "2D Echo",
              bodyPart: "Heart",
              date: getPastDate(3),
              impression: "Dilated left ventricle with global hypokinesia. Left ventricular ejection fraction (LVEF) 35%. Grade II diastolic dysfunction."
            }
          },
          {
            id: "rep-mi-kft",
            type: "LAB_PANELS",
            title: "KFT Panel",
            date: getPastDate(2),
            fileName: "kft.jpg",
            fileType: "image",
            fileSizeKb: 118,
            labParameters: [
              { parameter: "Serum Creatinine", value: "1.4", unit: "mg/dL", normalRange: "0.7 - 1.2", status: "high", isAbnormal: true, date: getPastDate(2), panelName: "KFT" },
              { parameter: "Serum Potassium", value: "5.4", unit: "mEq/L", normalRange: "3.5 - 5.0", status: "high", isAbnormal: true, date: getPastDate(2), panelName: "KFT" }
            ]
          }
        ]
      },
      {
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
          { id: "med-ps-1", name: "Torsemide", dose: "20 mg", frequency: "OD", timing: "8:00 AM (Morning)", rawText: "Torsemide 20 mg OD morning", startDate: getPastDate(90), prescribedBy: "Dr. S. Mehta" },
          { id: "med-ps-2", name: "Sodium Bicarbonate", dose: "500 mg", frequency: "TDS", timing: "After Meals (Breakfast, Lunch, Dinner)", rawText: "Sodium Bicarbonate 500 mg TDS", startDate: getPastDate(90), prescribedBy: "Dr. S. Mehta" },
          { id: "med-ps-3", name: "Nifedipine Retard", dose: "20 mg", frequency: "BD", timing: "8:00 AM & 8:00 PM", rawText: "Nifedipine Retard 20 mg BD", startDate: getPastDate(90), prescribedBy: "Dr. S. Mehta" }
        ],
        notes: [],
        tests: [
          { id: "test-ps-lipid", name: "Lipid Profile", date: getPastDate(21), value: "LDL 82", unit: "mg/dL", normalRange: "< 100", status: "normal", isAbnormal: false },
          { id: "test-ps-1", name: "eGFR", date: getPastDate(21), value: "62", unit: "mL/min/1.73m²", normalRange: "> 60", status: "normal" },
          { id: "test-ps-2", name: "Serum Creatinine", date: getPastDate(21), value: "0.8", unit: "mg/dL", normalRange: "0.6 - 1.1", status: "normal" },
          { id: "test-ps-3", name: "Serum Potassium", date: getPastDate(21), value: "4.3", unit: "mEq/L", normalRange: "3.5 - 5.0", status: "normal" },
          { id: "test-ps-ecg", name: "12-Lead ECG", date: getPastDate(28), value: "Normal sinus rhythm", unit: "report", normalRange: "Normal sinus rhythm", status: "normal" },
        ],
        reports: [
          {
            id: "rep-ps-ana",
            type: "LAB_PANELS",
            title: "ANA by IFA",
            date: getPastDate(18),
            fileName: "ana-test.pdf",
            fileType: "pdf",
            fileSizeKb: 96,
            labParameters: [
              {
                parameter: "Antinuclear Antibodies (ANA) by IFA",
                value: "Positive",
                unit: "Titre",
                normalRange: "Negative (< 1:80)",
                status: "abnormal",
                isAbnormal: true,
                date: getPastDate(18),
                panelName: "ANA",
                titre: "1:320",
                pattern: "Speckled pattern"
              }
            ]
          }
        ]
      }
    ];

    const seedApprovals = [
      {
        id: "appr-mi-1",
        patientId: "pat-mohammed-iqbal",
        patientName: "Mohammed Iqbal",
        tool: "alert_doctor",
        details: {
          reason: "Sudden weight gain +2.8 kg in 3 days; swollen ankles and exertional breathlessness in heart failure patient.",
          severity: "urgent",
          action: "Review diuretic dosage and request urgent in-clinic evaluation.",
        },
        patientWords: "Doctor, my weight jumped from 74 kg to nearly 77 kg in the past 3 days and my ankles feel tight and swollen. Should I double my water pill today?",
        status: "pending",
        createdAt: Date.now() - 3600 * 1000 * 3,
      },
      {
        id: "appr-rk-1",
        patientId: "pat-ramesh-kumar",
        patientName: "Ramesh Kumar",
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
        createdAt: Date.now() - 3600 * 1000 * 4,
      },
    ];

    for (const item of patients) {
      const pid = item.patient.id;
      await setDoc(doc(db, "patients", pid), item.patient);

      for (const m of item.medicines) {
        await setDoc(doc(db, "patients", pid, "medicines", m.id), { ...m, patientId: pid });
      }

      for (const n of item.notes) {
        await setDoc(doc(db, "patients", pid, "notes", n.id), { ...n, patientId: pid });
      }

      if (item.tests) {
        for (const t of item.tests) {
          await setDoc(doc(db, "patients", pid, "tests", t.id), { ...t, patientId: pid });
        }
      }

      if (item.reports) {
        for (const r of item.reports) {
          await setDoc(doc(db, "patients", pid, "reports", r.id), { ...r, patientId: pid });
        }
      }

      // 35 days readings & doses
      for (let i = 0; i < 35; i++) {
        const daysAgo = 34 - i;
        const date = getPastDate(daysAgo);

        let bp_systolic = null;
        let bp_diastolic = null;
        let sugar_fasting = null;
        let sugar_after_meal = null;
        let weight_kg = 68.0;
        let symptoms: string[] = [];

        if (pid === "pat-mohammed-iqbal") {
          bp_systolic = 156 + (i % 8);
          bp_diastolic = 94 + (i % 4);
          weight_kg = daysAgo === 0 ? 76.8 : daysAgo === 1 ? 75.8 : daysAgo === 2 ? 74.9 : daysAgo === 3 ? 74.4 : 74.0;
          symptoms = daysAgo === 0
            ? ["Bilateral ankle swelling", "Exertional breathlessness", "Weight gain +2.8kg in 3 days"]
            : daysAgo === 1
            ? ["Mild swelling in ankles"]
            : [];
        } else if (pid === "pat-ramesh-kumar") {
          const missed = [1, 3, 4, 6, 9, 12, 15, 17, 20, 24, 27, 30].includes(daysAgo);
          bp_systolic = missed ? 148 + (i % 5) : 132 + (i % 4);
          bp_diastolic = missed ? 92 + (i % 4) : 80 + (i % 3);
          weight_kg = 71.5;
          symptoms = missed ? ["Morning headache"] : [];
        } else if (pid === "pat-anjali-das") {
          bp_systolic = 172 + (i % 12);
          bp_diastolic = 102 + (i % 6);
          sugar_fasting = 215 + (i % 28);
          sugar_after_meal = 255 + (i % 32);
          weight_kg = 64.0;
          symptoms = daysAgo <= 2 ? ["Severe dizziness", "Headache"] : [];
        } else if (pid === "pat-sunita-devi") {
          bp_systolic = 134 + (i % 6);
          bp_diastolic = 84 + (i % 4);
          sugar_fasting = 148 + (i % 14);
          sugar_after_meal = 198 + (i % 18);
          weight_kg = 59.2;
          symptoms = daysAgo === 0 ? ["Abdominal pain"] : [];
        } else if (pid === "pat-priya-sharma") {
          bp_systolic = 122 + (i % 4);
          bp_diastolic = 76 + (i % 3);
          weight_kg = 62.1;
        }

        const readingDoc: any = {
          id: `read-${pid}-${daysAgo}`,
          patientId: pid,
          date,
          timestamp: getPastTimestamp(daysAgo, "08:15:00"),
          weight_kg,
          symptoms,
          source: "chat",
        };
        if (bp_systolic != null) readingDoc.bp_systolic = bp_systolic;
        if (bp_diastolic != null) readingDoc.bp_diastolic = bp_diastolic;
        if (sugar_fasting != null) readingDoc.sugar_fasting = sugar_fasting;
        if (sugar_after_meal != null) readingDoc.sugar_after_meal = sugar_after_meal;

        await setDoc(doc(db, "patients", pid, "readings", `read-${pid}-${daysAgo}`), readingDoc);

        for (const m of item.medicines) {
          let taken = true;
          if (pid === "pat-ramesh-kumar" && m.id === "med-rk-2") {
            taken = ![1, 3, 4, 6, 9, 12, 15, 17, 20, 24, 27, 30].includes(daysAgo);
          } else if (pid === "pat-mohammed-iqbal" && m.id === "med-mi-1") {
            taken = ![1, 2, 8, 15, 23].includes(daysAgo);
          } else if (pid === "pat-sunita-devi" && m.id === "med-sd-2") {
            taken = ![1, 3, 5, 10, 16, 22].includes(daysAgo);
          } else if (pid === "pat-anjali-das" && daysAgo % 4 === 1) {
            taken = false;
          }

          await setDoc(doc(db, "patients", pid, "doses", `dose-${m.id}-${daysAgo}`), {
            id: `dose-${m.id}-${daysAgo}`,
            patientId: pid,
            medicine: `${m.name} ${m.dose}`,
            rawText: m.rawText,
            date,
            timeOfDay: m.timing,
            taken,
            status: taken ? "taken" : "not_taken",
            timestamp: getPastTimestamp(daysAgo, m.timing.includes("Dinner") || m.timing.includes("Night") ? "20:30:00" : "08:00:00"),
          });
        }
      }

      // Initial welcome message
      const welcomeId = `msg-${pid}-init`;
      let welcome = "Hello! How are you feeling today? You can share your blood pressure or sugar readings here.";
      if (item.patient.language === "Hindi") welcome = "नमस्ते! आज आप कैसा महसूस कर रहे हैं? आप यहाँ अपना ब्लड प्रेशर या शुगर का माप साझा कर सकते हैं।";
      if (item.patient.language === "Bengali") welcome = "নমস্কার! আজ আপনার কেমন লাগছে? আপনি এখানে আপনার রক্তচাপ বা সুগারের মাপ জানাতে পারেন।";

      await setDoc(doc(db, "patients", pid, "messages", welcomeId), {
        id: welcomeId,
        patientId: pid,
        sender: "agent",
        text: welcome,
        timestamp: new Date().toISOString(),
      });
    }

    // Seed voice check-in sessions for Ramesh Kumar
    await setDoc(doc(db, "patients", "pat-ramesh-kumar", "voice_checkins", "voice-rk-1"), {
      id: "voice-rk-1",
      patientId: "pat-ramesh-kumar",
      startedAt: getPastTimestamp(2, "08:30:00"),
      endedAt: getPastTimestamp(2, "08:32:30"),
      durationSeconds: 150,
      status: "completed",
      language: "Hindi",
      summaryEn: "Morning voice check-in completed. Patient confirmed BP was 134/84 mmHg and morning Telmisartan 40 mg was taken. Noted mild fatigue; reminded to rest.",
      transcript: [
        { speaker: "agent", text: "नमस्ते रमेश जी, आज आप कैसा महसूस कर रहे हैं?", timestamp: getPastTimestamp(2, "08:30:05") },
        { speaker: "patient", text: "नमस्ते, आज सुबह का बीपी 134/84 आया है।", timestamp: getPastTimestamp(2, "08:30:20") },
        { speaker: "agent", text: "आपने बीपी बताया 134/84, क्या यह ठीक है? और क्या आपने सुबह की टेल्मिसार्टन ले ली?", timestamp: getPastTimestamp(2, "08:30:35") },
        { speaker: "patient", text: "हाँ ठीक है, और दवा ले ली है।", timestamp: getPastTimestamp(2, "08:30:45") },
        { speaker: "agent", text: "बहुत अच्छा। क्या कोई नई या बढ़ती तकलीफ महसूस हो रही है?", timestamp: getPastTimestamp(2, "08:30:58") },
        { speaker: "patient", text: "नहीं, बस थोड़ी थकान है बाकी सब ठीक है।", timestamp: getPastTimestamp(2, "08:31:10") },
        { speaker: "agent", text: "धन्यवाद रमेश जी। अपना ध्यान रखें और आराम करें। आपका दिन शुभ हो।", timestamp: getPastTimestamp(2, "08:31:25") }
      ],
      readingsCaptured: [
        { type: "bp", values: { systolic: 134, diastolic: 84 }, time: "morning" }
      ],
      dosesCaptured: [
        { medicineId: "med-rk-1", medicineName: "Telmisartan 40 mg", taken: true, time: "morning" }
      ],
      symptomsReported: ["mild fatigue"],
      triageColor: "GREEN",
      triageReason: "ESC 2024 home BP 134/84 mmHg near target, Telmisartan taken",
    });

    await setDoc(doc(db, "patients", "pat-ramesh-kumar", "voice_checkins", "voice-rk-2"), {
      id: "voice-rk-2",
      patientId: "pat-ramesh-kumar",
      startedAt: getPastTimestamp(1, "09:15:00"),
      endedAt: getPastTimestamp(1, "09:16:00"),
      durationSeconds: 60,
      status: "incomplete",
      language: "Hindi",
      summaryEn: "Voice check-in dropped after 60s before morning dose confirmation.",
      transcript: [
        { speaker: "agent", text: "नमस्ते रमेश जी, आज आप कैसा महसूस कर रहे हैं?", timestamp: getPastTimestamp(1, "09:15:05") },
        { speaker: "patient", text: "नमस्ते, आवाज कट रही है...", timestamp: getPastTimestamp(1, "09:15:20") }
      ],
      readingsCaptured: [],
      dosesCaptured: [],
      symptomsReported: [],
      triageColor: "AMBER",
      triageReason: "Voice check-in incomplete, doctor to review",
    });

    // Seed voice check-in session for Anjali Das
    await setDoc(doc(db, "patients", "pat-anjali-das", "voice_checkins", "voice-ad-1"), {
      id: "voice-ad-1",
      patientId: "pat-anjali-das",
      startedAt: getPastTimestamp(3, "08:45:00"),
      endedAt: getPastTimestamp(3, "08:47:45"),
      durationSeconds: 165,
      status: "completed",
      language: "Bengali",
      summaryEn: "Fasting blood sugar 135 mg/dL reported; Glimepiride taken. No dizziness reported.",
      transcript: [
        { speaker: "agent", text: "নমস্কার অঞ্জলি দিদি, আজ আপনার কেমন লাগছে?", timestamp: getPastTimestamp(3, "08:45:05") },
        { speaker: "patient", text: "আজ সকালের সুগার ১৩৫ এসেছে।", timestamp: getPastTimestamp(3, "08:45:20") },
        { speaker: "agent", text: "আপনি সুগার বললেন ১৩৫, এটা কি ঠিক আছে? সকালের ওষুধ কি খেয়েছেন?", timestamp: getPastTimestamp(3, "08:45:35") },
        { speaker: "patient", text: "হ্যাঁ, ওষুধ খেয়েছি। মাথা ঘোরেনি।", timestamp: getPastTimestamp(3, "08:45:48") },
        { speaker: "agent", text: "ধন্যবাদ অঞ্জলি দিদি। ভালো থাকবেন ও বিশ্রাম নেবেন।", timestamp: getPastTimestamp(3, "08:46:00") }
      ],
      readingsCaptured: [
        { type: "sugar_fasting", values: { value: 135 }, time: "fasting" }
      ],
      dosesCaptured: [
        { medicineId: "med-ad-1", medicineName: "Glimepiride 2 mg", taken: true, time: "morning" }
      ],
      symptomsReported: [],
      triageColor: "GREEN",
      triageReason: "ADA 2026 fasting sugar near target, morning dose taken",
    });

    for (const a of seedApprovals) {
      await setDoc(doc(db, "approvals", a.id), a);
    }

    return NextResponse.json({
      success: true,
      message: "Demo patients and clinical records restored to clean seed state.",
    });
  } catch (error: unknown) {
    return safeServerError(error, "Failed to reset demo data.");
  }
}
