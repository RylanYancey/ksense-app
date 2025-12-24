import "dotenv/config";
const BASE_URL = "https://assessment.ksensetech.com/api";
const API_KEY = process.env.API_KEY ?? "";

interface Patient {
  patient_id: string;
  name: string;
  age?: number;
  gender: "M" | "F" | string;
  blood_pressure?: string;
  temperature?: number;
  visit_date: string;
  diagnosis: string;
  medications: string;
}

async function readPatients(): Promise<Record<string, Patient>> {
  let page = 1;
  let patients: Record<string, Patient> = {};
  outer: while (true) {
    let res = await fetch(`${BASE_URL}/patients?page=${page}&limit=20`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": API_KEY,
      },
    });

    if (!res.ok) {
      console.error(`Failed: ${res.statusText}`);
    }

    // Trigger retry on error
    switch (res.status) {
      case 429:
        await new Promise(() => setTimeout(() => {}, 250));
        continue outer;
      case 500:
      case 503:
        continue outer;
      default:
        page += 1;
    }

    type Response = {
      data: Patient[];
      pagination: {
        hasNext: boolean;
      };
    };

    // Parse and store patient data
    let body = (await res.json()) as Response;
    patients = {
      ...patients,
      ...Object.fromEntries(body.data.map((p) => [p.patient_id, p])),
    };

    if (!body.pagination.hasNext) {
      return patients;
    }
  }
}

let patients = await readPatients();

let submit: Record<string, string[]> = {
  high_risk_patients: [],
  fever_patients: [],
  data_quality_issues: [],
};

// evaluate patients and collect results for submission.
for (const patient of Object.values(patients)) {
  let score = 0;
  let is_data_quality_issues = !(
    !!patient.age &&
    !!patient.temperature &&
    !!patient.blood_pressure
  );

  // age attribution
  if (!!patient.age && patient.age >= 40) {
    score += 1;
    if (patient.age > 65) {
      score += 1;
    }
  }

  // temperature attribution
  if (!!patient.temperature && patient.temperature > 99.5) {
    submit.fever_patients.push(patient.patient_id);
    score += 1;
    if (patient.temperature >= 101) {
      score += 1;
    }
  }

  // blood pressure attribution
  if (!!patient.blood_pressure) {
    let [systolic, diastolic] = patient.blood_pressure.split("/").map(Number);
    if (!Number.isNaN(systolic) && !Number.isNaN(diastolic)) {
      if (systolic >= 140 || diastolic >= 90) {
        score += 3;
      } else if (
        (systolic >= 130 && systolic <= 139) ||
        (diastolic >= 80 && diastolic <= 89)
      ) {
        score += 2;
      } else if (systolic >= 120 && systolic <= 129 && diastolic < 80) {
        score += 1;
      } else if (systolic < 120 && diastolic < 80) {
        score += 0;
      }
    } else {
      is_data_quality_issues = true;
    }
  }

  if (is_data_quality_issues) {
    submit.data_quality_issues.push(patient.patient_id);
  }

  if (score >= 4) {
    submit.high_risk_patients.push(patient.patient_id);
  }
}

fetch("https://assessment.ksensetech.com/api/submit-assessment", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": API_KEY,
  },
  body: JSON.stringify(submit),
})
  .then((response) => response.json())
  .then((data) => {
    console.log("Assessment Results:", data);
  });
