// Programmatically synchronized with firebase-blueprint.json schema constraints
export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const RESUME_CODE_PATTERN = /^[A-Z0-9-]+$/;

export const FIELD_LIMITS = {
  displayName: { min: 2, max: 100 },
  email: { min: 3, max: 160 },
  phone: { min: 7, max: 24 },
  streetAddress: { min: 3, max: 240 },
  resumeCode: { min: 4, max: 32 },
  fullName: { min: 2, max: 100 },
  headline: { min: 4, max: 140 },
  primaryTrade: { min: 2, max: 60 },
  city: { min: 2, max: 80 },
  state: { min: 2, max: 80 },
  educationLevel: { min: 2, max: 80 },
  workHistorySummary: { min: 10, max: 1000 },
  skillsMaxItems: 12,
  certificationsMaxItems: 8,
  languagesMaxItems: 6,
  companyName: { min: 2, max: 120 },
  industry: { min: 2, max: 80 },
  companyAbout: { min: 10, max: 800 },
  jobTitle: { min: 3, max: 120 },
  jobDescription: { min: 10, max: 2000 },
  requiredSkillsMaxItems: 10,
  benefitsMaxItems: 8,
  coverNoteMax: 600,
  messageText: { min: 1, max: 1500 },
  reviewComment: { min: 5, max: 600 },
  documentReference: { min: 3, max: 120 },
  issuingAuthority: { min: 2, max: 120 },
  verificationNotesMax: 400,
  replacementDetails: { min: 10, max: 600 },
} as const;

export const BLUE_COLLAR_TRADES = [
  'Industrial Electrician',
  'CNC & Lathe Machinist',
  'TIG / MIG Welder',
  'HVAC Technician',
  'Warehouse & Forklift Operator',
  'Commercial Driver (HMV/LMV)',
  'Plumbing & Pipefitter',
  'Construction Mason & Carpenter',
  'Plant Maintenance Mechanic',
] as const;

export const GREY_COLLAR_TRADES = [
  'Floor Shift Supervisor',
  'Logistics & Dispatch Coordinator',
  'Quality Assurance Inspector',
  'EHS & Site Safety Officer',
  'Inventory Control Specialist',
  'Field Service Technician',
  'Retail Store Lead',
  'Facility Operations Coordinator',
] as const;

export function sanitizeString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function sanitizeStringList(raw: string, maxItems: number, maxItemLen = 40): string[] {
  return raw
    .split(',')
    .map((item) => item.trim().slice(0, maxItemLen))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

export function generateResumeCode(uid: string): string {
  const suffix = uid.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6) || 'WRK001';
  return `TG-RES-${suffix}`;
}

export function validateLength(value: string, label: string, min: number, max: number): string | null {
  const len = value.trim().length;
  if (len < min) return `${label} must be at least ${min} characters.`;
  if (len > max) return `${label} must be at most ${max} characters.`;
  return null;
}
