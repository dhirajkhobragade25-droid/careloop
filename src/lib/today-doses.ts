/**
 * Today's medicine cards for the patient, built from the doctor's prescription.
 *
 * Dose records only exist once a dose has been ticked (or seeded for the demo).
 * Every prescribed medicine still gets a card today, so the list never goes empty
 * the day after the demo data was made. Medicines come only from the doctor's
 * prescription; this never adds, removes or changes a medicine.
 */
import type { DoseRecord, Medicine } from "@/types/careloop";

export function medicineLabel(m: Pick<Medicine, "name" | "dose">): string {
  return `${m.name || ""} ${m.dose || ""}`.trim();
}

/** Stable id for today's dose of one medicine, so ticking twice updates one record. */
export function todayDoseId(medicineId: string, date: string): string {
  return `dose-${medicineId}-${date}`;
}

function sameMedicine(d: DoseRecord, m: Medicine): boolean {
  if (d.medicineId) return d.medicineId === m.id;
  const label = medicineLabel(m).toLowerCase();
  return (
    (Boolean(m.rawText) && d.rawText === m.rawText) ||
    (Boolean(label) && (d.medicine || "").trim().toLowerCase() === label)
  );
}

export function buildTodayDoses(medicines: Medicine[], records: DoseRecord[], today: string): DoseRecord[] {
  const todays = records.filter((d) => d.date === today);
  const pending: DoseRecord[] = [];
  for (const m of medicines) {
    if (!m?.id) continue;
    if (todays.some((d) => sameMedicine(d, m))) continue;
    pending.push({
      id: todayDoseId(m.id, today),
      medicineId: m.id,
      medicine: medicineLabel(m),
      rawText: m.rawText || medicineLabel(m),
      date: today,
      timeOfDay: m.timing || "",
      taken: null,
      status: "no_report",
      timestamp: "",
    });
  }
  return [...todays, ...pending];
}
