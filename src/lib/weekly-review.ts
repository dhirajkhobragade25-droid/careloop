/**
 * src/lib/weekly-review.ts
 *
 * Core computation, code safety filtering, and drafting for Weekly Review.
 * Computes all weekly numbers in pure TypeScript (Rule: Gemini never calculates).
 */

import {
  Patient,
  Reading,
  DoseRecord,
  PatientNote,
  Medicine,
  WeeklyReviewData,
} from "@/types/careloop";

/**
 * Format a Date object to YYYY-MM-DD
 */
export function formatDate(d: Date): string {
  return d.toISOString().split("T")[0];
}

/**
 * Compute objective weekly metrics in pure TypeScript from the patient's inputs
 * for the last 7 days, with the 4 weeks before for comparison (35 days total).
 */
export function computeWeeklyStats(
  patient: Patient,
  readings: Reading[],
  doses: DoseRecord[],
  notes: PatientNote[],
  medicines: Medicine[] = [],
  refDate: Date = new Date()
): WeeklyReviewData {
  const ref = new Date(refDate);

  // Define date windows:
  // Review week: last 7 days (day 0 to day 6 past)
  const endReviewDate = new Date(ref);
  const startReviewDate = new Date(ref);
  startReviewDate.setDate(startReviewDate.getDate() - 6);

  // Baseline window: prior 4 weeks (day 7 to day 34 past, 28 days)
  const endBaselineDate = new Date(ref);
  endBaselineDate.setDate(endBaselineDate.getDate() - 7);
  const startBaselineDate = new Date(ref);
  startBaselineDate.setDate(startBaselineDate.getDate() - 34);

  const startReviewStr = formatDate(startReviewDate);
  const endReviewStr = formatDate(endReviewDate);
  const startBaselineStr = formatDate(startBaselineDate);
  const endBaselineStr = formatDate(endBaselineDate);

  // Filter readings
  const reviewReadings = readings.filter(
    (r) => r.date >= startReviewStr && r.date <= endReviewStr
  );
  const baselineReadings = readings.filter(
    (r) => r.date >= startBaselineStr && r.date <= endBaselineStr
  );

  // --- 1. BLOOD PRESSURE METRICS ---
  const bpReview = reviewReadings.filter(
    (r) => typeof r.bp_systolic === "number" && typeof r.bp_diastolic === "number"
  );
  const bpBaseline = baselineReadings.filter(
    (r) => typeof r.bp_systolic === "number" && typeof r.bp_diastolic === "number"
  );

  const targetSys = patient.targets?.bp_systolic ?? null;
  const targetDia = patient.targets?.bp_diastolic ?? null;
  const hasBpTarget = targetSys !== null && targetDia !== null;

  // Unique days with BP readings in review week
  const bpDaysSet = new Set(bpReview.map((r) => r.date));
  const bpRecordedDays = bpDaysSet.size;

  let avgSys: number | null = null;
  let avgDia: number | null = null;
  let minSys: number | null = null;
  let maxSys: number | null = null;
  let minDia: number | null = null;
  let maxDia: number | null = null;
  let daysAboveBpTarget = 0;

  if (bpReview.length > 0) {
    const sysVals = bpReview.map((r) => r.bp_systolic!);
    const diaVals = bpReview.map((r) => r.bp_diastolic!);
    avgSys = Math.round(sysVals.reduce((a, b) => a + b, 0) / sysVals.length);
    avgDia = Math.round(diaVals.reduce((a, b) => a + b, 0) / diaVals.length);
    minSys = Math.min(...sysVals);
    maxSys = Math.max(...sysVals);
    minDia = Math.min(...diaVals);
    maxDia = Math.max(...diaVals);

    // Calculate days above target:
    // A day is above target if any reading on that day exceeds target
    if (hasBpTarget) {
      for (const date of bpDaysSet) {
        const dayReadings = bpReview.filter((r) => r.date === date);
        const dayAbove = dayReadings.some(
          (r) => r.bp_systolic! > targetSys! || r.bp_diastolic! > targetDia!
        );
        if (dayAbove) daysAboveBpTarget++;
      }
    }
  }

  let baselineAvgSys: number | null = null;
  let baselineAvgDia: number | null = null;
  if (bpBaseline.length > 0) {
    baselineAvgSys = Math.round(
      bpBaseline.reduce((acc, r) => acc + r.bp_systolic!, 0) / bpBaseline.length
    );
    baselineAvgDia = Math.round(
      bpBaseline.reduce((acc, r) => acc + r.bp_diastolic!, 0) / bpBaseline.length
    );
  }

  // --- 2. BLOOD SUGAR METRICS ---
  const fastingReview = reviewReadings.filter(
    (r) => typeof r.sugar_fasting === "number"
  );
  const fastingBaseline = baselineReadings.filter(
    (r) => typeof r.sugar_fasting === "number"
  );
  const postMealReview = reviewReadings.filter(
    (r) => typeof r.sugar_after_meal === "number"
  );
  const postMealBaseline = baselineReadings.filter(
    (r) => typeof r.sugar_after_meal === "number"
  );

  const targetFasting = patient.targets?.sugar_fasting ?? null;
  const targetPostMeal = patient.targets?.sugar_after_meal ?? null;
  const hasFastingTarget = targetFasting !== null;
  const hasPostMealTarget = targetPostMeal !== null;

  const fastingDaysSet = new Set(fastingReview.map((r) => r.date));
  const postMealDaysSet = new Set(postMealReview.map((r) => r.date));

  let avgFasting: number | null = null;
  let minFasting: number | null = null;
  let maxFasting: number | null = null;
  let fastingDaysAbove = 0;

  if (fastingReview.length > 0) {
    const vals = fastingReview.map((r) => r.sugar_fasting!);
    avgFasting = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    minFasting = Math.min(...vals);
    maxFasting = Math.max(...vals);

    if (hasFastingTarget) {
      for (const d of fastingDaysSet) {
        const dayReadings = fastingReview.filter((r) => r.date === d);
        if (dayReadings.some((r) => r.sugar_fasting! > targetFasting!)) {
          fastingDaysAbove++;
        }
      }
    }
  }

  let avgPostMeal: number | null = null;
  let minPostMeal: number | null = null;
  let maxPostMeal: number | null = null;
  let postMealDaysAbove = 0;

  if (postMealReview.length > 0) {
    const vals = postMealReview.map((r) => r.sugar_after_meal!);
    avgPostMeal = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    minPostMeal = Math.min(...vals);
    maxPostMeal = Math.max(...vals);

    if (hasPostMealTarget) {
      for (const d of postMealDaysSet) {
        const dayReadings = postMealReview.filter((r) => r.date === d);
        if (dayReadings.some((r) => r.sugar_after_meal! > targetPostMeal!)) {
          postMealDaysAbove++;
        }
      }
    }
  }

  const baselineAvgFasting =
    fastingBaseline.length > 0
      ? Math.round(
          fastingBaseline.reduce((acc, r) => acc + r.sugar_fasting!, 0) /
            fastingBaseline.length
        )
      : null;

  const baselineAvgPostMeal =
    postMealBaseline.length > 0
      ? Math.round(
          postMealBaseline.reduce((acc, r) => acc + r.sugar_after_meal!, 0) /
            postMealBaseline.length
        )
      : null;

  // --- 3. WEIGHT METRICS (Heart Failure) ---
  const isHF = (patient.conditions || []).some((c) =>
    /heart failure|hfref|hfpef/i.test(c)
  );
  let weightData: WeeklyReviewData["weight"] = undefined;

  if (isHF) {
    const weightReview = reviewReadings.filter(
      (r) => typeof r.weight_kg === "number"
    );
    const weightBaseline = baselineReadings.filter(
      (r) => typeof r.weight_kg === "number"
    );

    const wDays = new Set(weightReview.map((r) => r.date)).size;
    let latestW: number | null = null;
    let avgW: number | null = null;
    let minW: number | null = null;
    let maxW: number | null = null;
    let baselineAvgW: number | null = null;
    let diffKg: number | null = null;

    if (weightReview.length > 0) {
      const vals = weightReview.map((r) => r.weight_kg!);
      avgW = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
      minW = Math.min(...vals);
      maxW = Math.max(...vals);
      // Sort chronologically for latest
      const sortedW = [...weightReview].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      latestW = sortedW[0].weight_kg!;
    }

    if (weightBaseline.length > 0) {
      const bVals = weightBaseline.map((r) => r.weight_kg!);
      baselineAvgW =
        Math.round((bVals.reduce((a, b) => a + b, 0) / bVals.length) * 10) / 10;
    }

    if (latestW !== null && baselineAvgW !== null) {
      diffKg = Math.round((latestW - baselineAvgW) * 10) / 10;
    }

    weightData = {
      isRelevant: true,
      recordedDays: wDays,
      latestWeight: latestW,
      avgWeight: avgW,
      minWeight: minW,
      maxWeight: maxW,
      baselineAvgWeight: baselineAvgW,
      weightChangeKg: diffKg,
    };
  }

  // --- 4. ADHERENCE METRICS (from patient's ticks) ---
  const reviewDoses = doses.filter(
    (d) => d.date >= startReviewStr && d.date <= endReviewStr
  );

  let totalExpected = 0;
  let totalTaken = 0;
  let totalMissed = 0;

  // Group by medicine
  const medMap = new Map<
    string,
    { medicineId: string; name: string; dose: string; taken: number; missed: number }
  >();

  // Ensure all current prescribed medicines are present in table
  for (const m of medicines) {
    medMap.set(m.name.toLowerCase(), {
      medicineId: m.id,
      name: m.name,
      dose: m.dose,
      taken: 0,
      missed: 0,
    });
  }

  for (const d of reviewDoses) {
    totalExpected++;
    if (d.taken === true) {
      totalTaken++;
    } else {
      totalMissed++;
    }

    // Match to medicine by name prefix
    const baseName = (d.medicine || d.rawText || "")
      .replace(/\s+\d+.*$/, "")
      .trim()
      .toLowerCase();

    let entry = medMap.get(baseName);
    if (!entry) {
      // Look for fuzzy key match
      for (const [k, v] of medMap.entries()) {
        if (baseName.includes(k) || k.includes(baseName)) {
          entry = v;
          break;
        }
      }
    }

    if (!entry) {
      entry = {
        medicineId: `med-${baseName}`,
        name: d.medicine || baseName,
        dose: "",
        taken: 0,
        missed: 0,
      };
      medMap.set(baseName, entry);
    }

    if (d.taken === true) {
      entry.taken++;
    } else {
      entry.missed++;
    }
  }

  const byMedicine = Array.from(medMap.values()).map((e) => {
    const medTotal = e.taken + e.missed;
    const pct = medTotal > 0 ? Math.round((e.taken / medTotal) * 100) : 100;
    return {
      medicineId: e.medicineId,
      name: e.name,
      dose: e.dose,
      taken: e.taken,
      missed: e.missed,
      pct,
    };
  });

  const overallAdherencePct =
    totalExpected > 0 ? Math.round((totalTaken / totalExpected) * 100) : 100;

  // Calculate longest consecutive missed run for any medicine
  let longestMissedRun: WeeklyReviewData["adherence"]["longestMissedRun"] = null;
  const sortedDoses = [...reviewDoses].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  // Group by specific medicine string
  const dosesByMedName = new Map<string, DoseRecord[]>();
  for (const d of sortedDoses) {
    const key = d.medicine || d.rawText || "Medicine";
    const arr = dosesByMedName.get(key) || [];
    arr.push(d);
    dosesByMedName.set(key, arr);
  }

  let maxStreak = 0;
  let streakMed = "";
  for (const [medKey, medDoseList] of dosesByMedName.entries()) {
    let currentStreak = 0;
    for (const d of medDoseList) {
      if (d.taken === false) {
        currentStreak++;
        if (currentStreak > maxStreak) {
          maxStreak = currentStreak;
          streakMed = medKey;
        }
      } else {
        currentStreak = 0;
      }
    }
  }

  if (maxStreak > 1) {
    longestMissedRun = {
      medicine: streakMed,
      count: maxStreak,
    };
  }

  // --- 5. PATIENT'S NOTES FROM THE WEEK ---
  const reviewNotes = notes
    .filter((n) => n.date >= startReviewStr && n.date <= endReviewStr)
    .map((n) => ({
      id: n.id,
      date: n.date,
      text: n.text,
      englishText: n.englishText,
      doctorReply: n.doctorReply,
      doctorReplyTranslated: n.doctorReplyTranslated,
    }));

  // --- 6. OBJECTIVE COMPUTED FACTS (PLAIN NUMBERS, NO SPECULATION) ---
  const computedFacts: string[] = [];

  if (bpRecordedDays > 0) {
    if (hasBpTarget) {
      computedFacts.push(
        `BP was recorded on ${bpRecordedDays} of 7 days; above target on ${daysAboveBpTarget} of ${bpRecordedDays} days (average ${avgSys}/${avgDia} mmHg vs target ${targetSys}/${targetDia} mmHg; range ${minSys}/${minDia} to ${maxSys}/${maxDia} mmHg).`
      );
    } else {
      computedFacts.push(
        `BP was recorded on ${bpRecordedDays} of 7 days (average ${avgSys}/${avgDia} mmHg; range ${minSys}/${minDia} to ${maxSys}/${maxDia} mmHg). No target set.`
      );
    }
    if (baselineAvgSys && baselineAvgDia) {
      computedFacts.push(
        `Prior 4-week BP baseline was ${baselineAvgSys}/${baselineAvgDia} mmHg.`
      );
    }
  } else {
    computedFacts.push(`No blood pressure readings recorded this week.`);
  }

  if (fastingReview.length > 0) {
    if (hasFastingTarget) {
      computedFacts.push(
        `Fasting blood sugar was recorded on ${fastingDaysSet.size} of 7 days; above target on ${fastingDaysAbove} of ${fastingDaysSet.size} days (average ${avgFasting} mg/dL vs target ${targetFasting} mg/dL; range ${minFasting} to ${maxFasting} mg/dL).`
      );
    } else {
      computedFacts.push(
        `Fasting blood sugar was recorded on ${fastingDaysSet.size} of 7 days (average ${avgFasting} mg/dL). No fasting target set.`
      );
    }
  }

  if (postMealReview.length > 0) {
    if (hasPostMealTarget) {
      computedFacts.push(
        `After-meal blood sugar was recorded on ${postMealDaysSet.size} of 7 days; above target on ${postMealDaysAbove} of ${postMealDaysSet.size} days (average ${avgPostMeal} mg/dL vs target ${targetPostMeal} mg/dL; range ${minPostMeal} to ${maxPostMeal} mg/dL).`
      );
    } else {
      computedFacts.push(
        `After-meal blood sugar was recorded on ${postMealDaysSet.size} of 7 days (average ${avgPostMeal} mg/dL). No post-meal target set.`
      );
    }
  }

  if (weightData && weightData.recordedDays > 0) {
    if (weightData.weightChangeKg !== null) {
      const sign = weightData.weightChangeKg > 0 ? "+" : "";
      computedFacts.push(
        `Weight was recorded on ${weightData.recordedDays} of 7 days (latest ${weightData.latestWeight} kg; change of ${sign}${weightData.weightChangeKg} kg compared to 4-week baseline of ${weightData.baselineAvgWeight} kg).`
      );
    } else {
      computedFacts.push(
        `Weight was recorded on ${weightData.recordedDays} of 7 days (average ${weightData.avgWeight} kg).`
      );
    }
  }

  if (totalExpected > 0) {
    computedFacts.push(
      `Prescription adherence was ${overallAdherencePct}% (${totalTaken} of ${totalExpected} doses taken).`
    );
    if (longestMissedRun) {
      computedFacts.push(
        `Longest missed medication run: ${longestMissedRun.count} consecutive doses of ${longestMissedRun.medicine}.`
      );
    }
  } else {
    computedFacts.push(`No dose ticks recorded this week.`);
  }

  if (reviewNotes.length > 0) {
    computedFacts.push(
      `Patient submitted ${reviewNotes.length} note(s) this week.`
    );
  }

  // --- 7. DEFAULT POINTS TO CONSIDER (DETERMINISTIC FALLBACK) ---
  const pointsToConsider: string[] = [];

  if (bpRecordedDays > 0 && hasBpTarget) {
    if (daysAboveBpTarget >= 3) {
      const doseSummary = totalExpected > 0 ? ` while doses were taken on ${totalTaken} of ${totalExpected} occasions` : "";
      pointsToConsider.push(
        `BP was above target on ${daysAboveBpTarget} of ${bpRecordedDays} days${doseSummary}. The BP plan may need review.`
      );
    } else {
      pointsToConsider.push(
        `BP was on target on ${bpRecordedDays - daysAboveBpTarget} of ${bpRecordedDays} days (average ${avgSys}/${avgDia} mmHg). Current BP control appears stable.`
      );
    }
  }

  if (fastingReview.length > 0 && hasFastingTarget && fastingDaysAbove >= 2) {
    pointsToConsider.push(
      `Fasting blood sugar was above target on ${fastingDaysAbove} of ${fastingDaysSet.size} days (average ${avgFasting} mg/dL vs target ${targetFasting} mg/dL). Glycemic plan may need review.`
    );
  }

  if (weightData && weightData.weightChangeKg !== null && weightData.weightChangeKg >= 1.5) {
    pointsToConsider.push(
      `Patient gained +${weightData.weightChangeKg} kg over 7 days compared to 4-week baseline in heart failure. Possible fluid retention to consider.`
    );
  }

  if (longestMissedRun && longestMissedRun.count >= 2) {
    pointsToConsider.push(
      `${longestMissedRun.medicine} had a missed run of ${longestMissedRun.count} consecutive doses. Dose timing or tolerability may warrant discussion.`
    );
  }

  if (pointsToConsider.length === 0) {
    pointsToConsider.push(
      `Patient completed ${totalTaken} of ${totalExpected || 7} tracked doses with stable parameters. Continue routine follow-up.`
    );
  }

  return {
    patientId: patient.id,
    startDate: startReviewStr,
    endDate: endReviewStr,
    bp: {
      recordedDays: bpRecordedDays,
      avgSystolic: avgSys,
      avgDiastolic: avgDia,
      minSystolic: minSys,
      maxSystolic: maxSys,
      minDiastolic: minDia,
      maxDiastolic: maxDia,
      daysAboveTarget: daysAboveBpTarget,
      targetSystolic: targetSys,
      targetDiastolic: targetDia,
      hasTarget: hasBpTarget,
      baselineAvgSystolic: baselineAvgSys,
      baselineAvgDiastolic: baselineAvgDia,
    },
    sugar: {
      fastingDays: fastingDaysSet.size,
      avgFasting,
      minFasting,
      maxFasting,
      fastingDaysAboveTarget: fastingDaysAbove,
      targetFasting,
      hasFastingTarget,
      postMealDays: postMealDaysSet.size,
      avgPostMeal,
      minPostMeal,
      maxPostMeal,
      postMealDaysAboveTarget: postMealDaysAbove,
      targetPostMeal,
      hasPostMealTarget,
      baselineAvgFasting,
      baselineAvgPostMeal,
    },
    weight: weightData,
    adherence: {
      totalExpected,
      totalTaken,
      totalMissed,
      overallAdherencePct,
      byMedicine,
      longestMissedRun,
    },
    notes: reviewNotes,
    computedFacts,
    pointsToConsider,
  };
}

/**
 * CODE SAFETY FILTER ON GEMINI'S POINTS TO CONSIDER
 *
 * Rule from prompt & CARELOOP_RULES.md:
 * "Code safety filter on Gemini's points: if a point names a medicine, a dose (mg, units, tablets)
 * or an instruction (start, stop, increase, decrease, switch, add), drop it and show the plain
 * computed fact instead. Add tests for this filter."
 */
const MEDICINE_NAME_REGEX =
  /\b(telmisartan|amlodipine|metformin|empagliflozin|torsemide|spironolactone|atorvastatin|aspirin|glimepiride|insulin|losartan|enalapril|ramipril|bisoprolol|carvedilol|metoprolol|furosemide|dapagliflozin|sitagliptin|vildagliptin|clopidogrel|rosuvastatin|hydrochlorothiazide|chlorthalidone)\b/i;

const DOSE_UNIT_REGEX =
  /\b\d+(\.\d+)?\s*(mg|mcg|µg|g|units?|tablets?|pills?|ml|iu|drops?)(?!\s*\/|\/)(?=[^\w/]|$)/i;

const INSTRUCTION_REGEX =
  /\b(start|stop|increase|decrease|switch|add|change dose|prescribe|discontinue|taper|reduce|raise|replace|up-titrate|down-titrate|titrate|substitute)\b/i;

export interface FilterResult {
  safePoints: string[];
  droppedCount: number;
  droppedReasons: Array<{ text: string; violation: string }>;
}

export function filterGeminiPoints(
  rawPoints: string[],
  computedFacts: string[] = []
): FilterResult {
  const safePoints: string[] = [];
  const droppedReasons: Array<{ text: string; violation: string }> = [];

  for (const point of rawPoints) {
    if (!point || typeof point !== "string") continue;
    const trimmed = point.trim();
    if (!trimmed) continue;

    // Check 1: Medicine names
    if (MEDICINE_NAME_REGEX.test(trimmed)) {
      droppedReasons.push({
        text: trimmed,
        violation: "Point named a specific medicine",
      });
      continue;
    }

    // Check 2: Doses (e.g. 5 mg, 40 mg, 10 units, 2 tablets)
    if (DOSE_UNIT_REGEX.test(trimmed)) {
      droppedReasons.push({
        text: trimmed,
        violation: "Point mentioned a medication dose or unit",
      });
      continue;
    }

    // Check 3: Prescriptive instructions (start, stop, increase, decrease, switch, add)
    if (INSTRUCTION_REGEX.test(trimmed)) {
      droppedReasons.push({
        text: trimmed,
        violation: "Point contained a prescriptive clinical instruction",
      });
      continue;
    }

    // Passed all code safety checks
    safePoints.push(trimmed);
  }

  // If points were dropped or empty, fallback to plain computed facts
  if (safePoints.length === 0 && computedFacts.length > 0) {
    for (const fact of computedFacts.slice(0, 3)) {
      // Re-frame the factual statement as a possibility if it highlights an above-target state
      if (fact.includes("above target")) {
        safePoints.push(`${fact} The plan may need review.`);
      } else {
        safePoints.push(fact);
      }
    }
  }

  return {
    safePoints,
    droppedCount: droppedReasons.length,
    droppedReasons,
  };
}

/**
 * Draft a polite, supportive message for the patient based on doctor's weekly decision
 */
export function draftWeeklyPatientMessage(
  decision: "continue_as_is" | "change" | "ask_to_visit",
  patientName: string,
  doctorNote?: string
): { englishText: string; hindiText: string; marathiText: string; bengaliText: string } {
  if (decision === "continue_as_is") {
    return {
      englishText: `Hello ${patientName}, your doctor reviewed your weekly readings and medicine records. Everything looks stable. Please continue taking your prescribed medicines on time.`,
      hindiText: `नमस्ते ${patientName}, आपके डॉक्टर ने आपकी इस सप्ताह की रीडिंग और दवाओं की जांच की है। सब कुछ स्थिर है। कृपया अपनी दवाएं समय पर लेते रहें।`,
      marathiText: `नमस्कार ${patientName}, तुमच्या डॉक्टरांनी तुमच्या आठवड्यातील नोंदी आणि औषधांची तपासणी केली आहे. सर्व काही स्थिर आहे. कृपया तुमची औषधे वेळेवर घेत राहा.`,
      bengaliText: `নমস্কার ${patientName}, আপনার ডাক্তার আপনার এই সপ্তাহের রিডিং এবং ওষুধের রেকর্ড পর্যালোচনা করেছেন। সবকিছু স্থিতিশীল রয়েছে। অনুগ্রহ করে সময়মতো ওষুধ সেবন চালিয়ে যান।`,
    };
  } else if (decision === "ask_to_visit") {
    return {
      englishText: `Hello ${patientName}, your doctor reviewed your weekly health summary and requests that you visit the clinic for a routine follow-up check-up.`,
      hindiText: `नमस्ते ${patientName}, आपके डॉक्टर ने आपके साप्ताहिक स्वास्थ्य सारांश की समीक्षा की है और आपसे नियमित जांच के लिए क्लिनिक आने का अनुरोध किया है।`,
      marathiText: `नमस्कार ${patientName}, तुमच्या डॉक्टरांनी तुमच्या साप्ताहिक आरोग्याचा आढावा घेतला आहे आणि नियमित तपासणीसाठी क्लिनिकला भेट देण्याची विनंती केली आहे.`,
      bengaliText: `নমস্কার ${patientName}, আপনার ডাক্তার আপনার সাপ্তাহিক স্বাস্থ্য সারাংশ পর্যালোচনা করেছেন এবং আপনাকে নিয়মিত ফলো-আপ পরীক্ষার জন্য ক্লিনিকে আসার অনুরোধ করেছেন।`,
    };
  } else {
    // "change"
    return {
      englishText: `Hello ${patientName}, your doctor reviewed your weekly progress and has updated your medication plan. Please check your updated schedule.`,
      hindiText: `नमस्ते ${patientName}, आपके डॉक्टर ने आपकी साप्ताहिक प्रगति की समीक्षा की है और आपकी दवा योजना को अपडेट किया है। कृपया अपना नया शेड्यूल देखें।`,
      marathiText: `नमस्कार ${patientName}, तुमच्या डॉक्टरांनी तुमच्या साप्ताहिक प्रगतीचा आढावा घेतला आहे आणि तुमची औषध योजना अपडेट केली आहे. कृपया तुमचे अपडेट केलेले वेळापत्रक पहा.`,
      bengaliText: `নমস্কার ${patientName}, আপনার ডাক্তার আপনার সাপ্তাহিক অগ্রগতি পর্যালোচনা করেছেন এবং আপনার ওষুধের পরিকল্পনা আপডেট করেছেন। অনুগ্রহ করে আপনার নতুন সময়সূচী দেখুন।`,
    };
  }
}
