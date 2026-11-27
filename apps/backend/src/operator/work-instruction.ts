export interface StationInstruction {
  revision: number;
  description: string;
  mode: 'PROCESS' | 'TRANSFORM';
  input: { kind: 'ISSUED' | 'PREDECESSOR'; unitIds?: string[] };
  maxInputKg?: string;
  output?: {
    kind: string;
    description: string;
    dimensionsMm?: { thickness?: string; width?: string; length?: string };
    pieces?: string;
    locationId?: string;
  };
  notes?: string;
}

export const stationReasonNames = {
  MATERIAL_MISMATCH: 'مغایرت مواد اولیه',
  MACHINE_FAILURE: 'خرابی دستگاه',
  INCOMPLETE_INSTRUCTION: 'ناقص بودن دستور کار',
  SPECIFICATION_INFEASIBLE: 'عدم امکان اجرای مشخصات',
  TECHNICAL: 'مشکل فنی',
  QUALITY: 'مشکل کیفی',
  OTHER: 'سایر موارد',
} as const;

export interface StationBlock {
  reasonCode: keyof typeof stationReasonNames;
  reason: string;
  occurredAt: string;
  actor: { issuer: string; subject: string; role: string };
  started: boolean;
}
