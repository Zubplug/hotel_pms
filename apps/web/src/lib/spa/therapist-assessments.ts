export type AssessmentCategoryKey =
  | 'MASSAGE_BODY'
  | 'FACIAL_SKINCARE'
  | 'HAIR_BARBER'
  | 'NAIL'
  | 'BEAUTY'
  | 'OTHER';

export type AssessmentFieldDef = {
  key: string;
  label: string;
  type: 'select' | 'text' | 'textarea';
  options?: readonly string[];
  placeholder?: string;
};

export type AssessmentTemplate = {
  category: AssessmentCategoryKey;
  title: string;
  description: string;
  fields: readonly AssessmentFieldDef[];
};

export const ASSESSMENT_TEMPLATES: Record<AssessmentCategoryKey, AssessmentTemplate> = {
  MASSAGE_BODY: {
    category: 'MASSAGE_BODY',
    title: 'Massage & Body Assessment',
    description: 'Capture pressure, tension zones, and comfort preferences before bodywork.',
    fields: [
      { key: 'pressure', label: 'Pressure Preference', type: 'select', options: ['Light', 'Medium', 'Firm', 'Deep Tissue', 'Variable'] },
      { key: 'focusAreas', label: 'Focus Areas', type: 'text', placeholder: 'e.g. Neck, upper back, lower lumbar, calves' },
      { key: 'avoidAreas', label: 'Areas to Avoid', type: 'text', placeholder: 'e.g. Left shoulder injury, recent surgery' },
      { key: 'tensionLevel', label: 'Observed Tension Level', type: 'select', options: ['Low', 'Moderate', 'High', 'Severe'] },
      { key: 'aromaOil', label: 'Oil / Aroma Preference', type: 'text', placeholder: 'e.g. Lavender, unscented, eucalyptus' },
      { key: 'notes', label: 'Pre-Treatment Condition', type: 'textarea', placeholder: 'Relevant posture or mobility observations' },
    ],
  },
  FACIAL_SKINCARE: {
    category: 'FACIAL_SKINCARE',
    title: 'Facial & Skincare Assessment',
    description: 'Document skin type, sensitivity, and active concerns for safe facial therapy.',
    fields: [
      { key: 'skinType', label: 'Skin Type', type: 'select', options: ['Normal', 'Dry', 'Oily', 'Combination', 'Sensitive'] },
      { key: 'primaryConcerns', label: 'Primary Concerns', type: 'text', placeholder: 'e.g. Dehydration, acne, hyperpigmentation, dullness' },
      { key: 'sensitivity', label: 'Sensitivity Level', type: 'select', options: ['Low', 'Moderate', 'High'] },
      { key: 'recentActives', label: 'Recent Active Products', type: 'text', placeholder: 'e.g. Retinol, AHA/BHA, prescription creams' },
      { key: 'notes', label: 'Pre-Treatment Skin Observations', type: 'textarea', placeholder: 'Redness, congestion, barrier notes' },
    ],
  },
  HAIR_BARBER: {
    category: 'HAIR_BARBER',
    title: 'Hair & Barber Assessment',
    description: 'Record hair texture, scalp condition, and requested style details.',
    fields: [
      { key: 'hairTexture', label: 'Hair Texture', type: 'select', options: ['Straight', 'Wavy', 'Curly', 'Coily', 'Fine', 'Thick'] },
      { key: 'scalpCondition', label: 'Scalp Condition', type: 'select', options: ['Healthy', 'Dry', 'Oily', 'Flaky', 'Sensitive'] },
      { key: 'desiredStyle', label: 'Desired Style / Length / Guard', type: 'text', placeholder: 'e.g. Low skin fade (#0.5–#2), scissor trim top' },
      { key: 'chemicalHistory', label: 'Recent Chemical / Colour Treatment', type: 'text', placeholder: 'e.g. Relaxer, bleach, dye within last 6 weeks' },
      { key: 'notes', label: 'Observations', type: 'textarea', placeholder: 'Cowlicks, breakage, or styling preferences' },
    ],
  },
  NAIL: {
    category: 'NAIL',
    title: 'Nail Care Assessment',
    description: 'Assess natural nail strength, cuticle health, and finish preferences.',
    fields: [
      { key: 'nailCondition', label: 'Natural Nail Condition', type: 'select', options: ['Healthy', 'Brittle', 'Peeling', 'Soft', 'Damaged'] },
      { key: 'cuticleHealth', label: 'Cuticle Condition', type: 'select', options: ['Healthy', 'Dry', 'Overgrown', 'Sensitive'] },
      { key: 'shapePreference', label: 'Shape & Length Preference', type: 'text', placeholder: 'e.g. Short almond, square, coffin' },
      { key: 'finishType', label: 'Coating / Finish', type: 'select', options: ['Natural / Buff', 'Regular Polish', 'Gel Polish', 'Builder Gel', 'Acrylic'] },
      { key: 'removalNeeded', label: 'Existing Coating Removal', type: 'select', options: ['None', 'Gel Removal', 'Acrylic Removal', 'Dip Removal'] },
    ],
  },
  BEAUTY: {
    category: 'BEAUTY',
    title: 'Beauty Treatment Assessment',
    description: 'Verify patch test status, treatment area, and shade or tint choices.',
    fields: [
      { key: 'treatmentArea', label: 'Treatment Area', type: 'text', placeholder: 'e.g. Brows, lashes, full arms, bikini' },
      { key: 'shadePreference', label: 'Shade / Tint / Curl Preference', type: 'text', placeholder: 'e.g. Natural brown tint, C-curl 10mm' },
      { key: 'patchTest', label: 'Patch Test Status', type: 'select', options: ['Not Required', 'Completed — Clear', 'Pending', 'Declined'] },
      { key: 'sensitivity', label: 'Skin Sensitivity Notes', type: 'textarea', placeholder: 'Previous reactions to wax, adhesive, or tint' },
    ],
  },
  OTHER: {
    category: 'OTHER',
    title: 'General Treatment Assessment',
    description: 'Capture client goals and pre-treatment observations.',
    fields: [
      { key: 'statedGoal', label: 'Client Goal / Concern', type: 'text', placeholder: 'What the client hopes to achieve today' },
      { key: 'preCondition', label: 'Pre-Treatment Condition', type: 'textarea', placeholder: 'Relevant observations prior to starting' },
      { key: 'preferences', label: 'Session Preferences', type: 'text', placeholder: 'Comfort, music, temperature, or product requests' },
    ],
  },
};

export function resolveAssessmentCategory(
  serviceCategory?: string | null,
  department?: string | null,
  serviceName?: string | null,
): AssessmentCategoryKey {
  const haystack = `${serviceCategory || ''} ${department || ''} ${serviceName || ''}`.toLowerCase();
  if (/nail|manicure|pedicure|gel|acrylic|cuticle/.test(haystack)) return 'NAIL';
  if (/hair|barber|cut|fade|beard|braid|loc|scalp|shampoo|blowout/.test(haystack)) return 'HAIR_BARBER';
  if (/facial|skin|peel|derma|microderm|hydrafacial|extraction|acne/.test(haystack)) return 'FACIAL_SKINCARE';
  if (/massage|body|scrub|wrap|aromatherapy|reflexology|stone|swedish|deep\s*tissue/.test(haystack)) return 'MASSAGE_BODY';
  if (/lash|brow|wax|makeup|beauty|tint|thread|henna/.test(haystack)) return 'BEAUTY';
  return 'OTHER';
}

export function getAssessmentTemplate(
  serviceCategory?: string | null,
  department?: string | null,
  serviceName?: string | null,
): AssessmentTemplate {
  return ASSESSMENT_TEMPLATES[resolveAssessmentCategory(serviceCategory, department, serviceName)];
}
