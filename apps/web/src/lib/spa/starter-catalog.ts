import type { SpaDepartment, SpaServiceType } from '@hotel-pms/types';

export type StarterServiceItem = {
  categoryName: string;
  categorySortOrder: number;
  code: string;
  name: string;
  description: string;
  treatmentType: SpaServiceType;
  department: SpaDepartment;
  serviceType: SpaServiceType;
  durationMinutes: number;
  bufferMinutes: number;
  price: number;
  requiresRoomType: string | null;
  requiredTherapists: number;
  patchTestRequiredHours: number | null;
  isConsultation?: boolean;
  consultationTier?: 'STANDARD' | 'PROFESSIONAL';
  consultationChannels?: Array<'CHAT' | 'VOICE' | 'VIDEO'>;
  variants?: Array<{
    code: string;
    name: string;
    durationMinutes: number;
    bufferMinutes: number;
    price: number;
    isDefault: boolean;
    sortOrder: number;
  }>;
};

export type StarterAddonItem = {
  code: string;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  bufferMinutes: number;
  sortOrder: number;
  linkServiceTypes: SpaServiceType[];
};

export type StarterRetailItem = {
  sku: string;
  name: string;
  brand: string;
  variantLabel: string;
  price: number;
  description: string;
};

export type StarterPack = {
  key: string;
  label: string;
  department: SpaDepartment | 'RETAIL';
  description: string;
  services: StarterServiceItem[];
  addons: StarterAddonItem[];
  retailProducts: StarterRetailItem[];
};

export type StarterPreset = {
  key: string;
  label: string;
  packKeys: string[];
};

export const STARTER_PACKS: StarterPack[] = [
  {
    key: 'massages',
    label: 'Massages',
    department: 'SPA',
    description: '12 classic & luxury massages with 60/90/120 min options + 4 add-ons.',
    services: [
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-SWEDISH',
        name: 'Swedish Relaxation Massage',
        description: 'Classic gentle, flowing full-body massage to ease tension and improve circulation.',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 60,
        bufferMinutes: 15,
        price: 30000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: null,
        variants: [
          { code: '60-MIN', name: '60 Min', durationMinutes: 60, bufferMinutes: 15, price: 30000, isDefault: true, sortOrder: 10 },
          { code: '90-MIN', name: '90 Min', durationMinutes: 90, bufferMinutes: 15, price: 42000, isDefault: false, sortOrder: 20 },
          { code: '120-MIN', name: '120 Min', durationMinutes: 120, bufferMinutes: 15, price: 55000, isDefault: false, sortOrder: 30 },
        ],
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-DEEP-TISSUE',
        name: 'Deep Tissue Massage',
        description: 'Targeted firm-pressure bodywork to release chronic muscle knots and tightness.',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 60,
        bufferMinutes: 15,
        price: 38000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: null,
        variants: [
          { code: '60-MIN', name: '60 Min', durationMinutes: 60, bufferMinutes: 15, price: 38000, isDefault: true, sortOrder: 10 },
          { code: '90-MIN', name: '90 Min', durationMinutes: 90, bufferMinutes: 15, price: 52000, isDefault: false, sortOrder: 20 },
          { code: '120-MIN', name: '120 Min', durationMinutes: 120, bufferMinutes: 15, price: 68000, isDefault: false, sortOrder: 30 },
        ],
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-HOT-STONE',
        name: 'Hot Stone Therapy Massage',
        description: 'Smooth heated basalt stones paired with soothing strokes for deep relaxation.',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 75,
        bufferMinutes: 15,
        price: 45000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: null,
        variants: [
          { code: '75-MIN', name: '75 Min', durationMinutes: 75, bufferMinutes: 15, price: 45000, isDefault: true, sortOrder: 10 },
          { code: '90-MIN', name: '90 Min', durationMinutes: 90, bufferMinutes: 15, price: 55000, isDefault: false, sortOrder: 20 },
        ],
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-AROMA',
        name: 'Aromatherapy Bliss Massage',
        description: 'Relaxing Swedish-style massage using curated pure essential oil blends.',
        treatmentType: 'AROMATHERAPY',
        department: 'SPA',
        serviceType: 'AROMATHERAPY',
        durationMinutes: 60,
        bufferMinutes: 15,
        price: 35000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: null,
        variants: [
          { code: '60-MIN', name: '60 Min', durationMinutes: 60, bufferMinutes: 15, price: 35000, isDefault: true, sortOrder: 10 },
          { code: '90-MIN', name: '90 Min', durationMinutes: 90, bufferMinutes: 15, price: 48000, isDefault: false, sortOrder: 20 },
        ],
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-BALINESE',
        name: 'Balinese Harmony Massage',
        description: 'Acupressure, gentle stretching, and long rhythmic strokes for full renewal.',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 60,
        bufferMinutes: 15,
        price: 40000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: null,
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-THAI',
        name: 'Traditional Thai Stretch Massage',
        description: 'Assisted yoga-like stretching and compression performed in loose attire.',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 60,
        bufferMinutes: 15,
        price: 42000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: null,
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-SPORTS',
        name: 'Sports & Recovery Massage',
        description: 'Focused myofascial release and stretching for active bodies and recovery.',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 60,
        bufferMinutes: 15,
        price: 42000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: null,
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-PRENATAL',
        name: 'Prenatal Comfort Massage',
        description: 'Gentle side-lying massage designed for expectant mothers (2nd/3rd trimester).',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 60,
        bufferMinutes: 15,
        price: 38000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: null,
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-REFLEX',
        name: 'Foot Reflexology',
        description: 'Targeted pressure-point therapy on the feet to restore balance and relieve fatigue.',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 45,
        bufferMinutes: 10,
        price: 22000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: null,
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-HNS',
        name: 'Head, Neck & Shoulder Massage',
        description: 'Focused upper-body tension relief ideal for desk fatigue and headaches.',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 30,
        bufferMinutes: 10,
        price: 18000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: null,
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-FOUR-HAND',
        name: 'Four-Hands Synchronized Massage',
        description: 'Two therapists working in harmony for deeply immersive full-body relaxation.',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 60,
        bufferMinutes: 15,
        price: 75000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 2,
        patchTestRequiredHours: null,
      },
      {
        categoryName: 'Massages',
        categorySortOrder: 10,
        code: 'SPA-COUPLES-MSG',
        name: 'Couples Harmony Massage',
        description: 'Side-by-side full-body massage for two in a private couples suite.',
        treatmentType: 'MASSAGE',
        department: 'SPA',
        serviceType: 'MASSAGE',
        durationMinutes: 60,
        bufferMinutes: 20,
        price: 75000,
        requiresRoomType: 'COUPLE',
        requiredTherapists: 2,
        patchTestRequiredHours: null,
        variants: [
          { code: '60-MIN', name: '60 Min (For 2)', durationMinutes: 60, bufferMinutes: 20, price: 75000, isDefault: true, sortOrder: 10 },
          { code: '90-MIN', name: '90 Min (For 2)', durationMinutes: 90, bufferMinutes: 20, price: 105000, isDefault: false, sortOrder: 20 },
        ],
      },
    ],
    addons: [
      { code: 'ADD-HOT-STONES', name: 'Hot Stones Upgrade', description: 'Heated basalt stones added to targeted areas.', price: 8000, durationMinutes: 15, bufferMinutes: 0, sortOrder: 10, linkServiceTypes: ['MASSAGE'] },
      { code: 'ADD-AROMA-OIL', name: 'Aromatherapy Oil Blend', description: 'Choice of lavender, eucalyptus, or citrus oil.', price: 5000, durationMinutes: 0, bufferMinutes: 0, sortOrder: 20, linkServiceTypes: ['MASSAGE'] },
      { code: 'ADD-SCALP-MASSAGE', name: 'Express Scalp Massage', description: '15-minute tension-relieving head & scalp massage.', price: 10000, durationMinutes: 15, bufferMinutes: 0, sortOrder: 30, linkServiceTypes: ['MASSAGE'] },
      { code: 'ADD-FOOT-REFLEX', name: 'Express Foot Reflexology', description: '15-minute soothing foot pressure-point add-on.', price: 10000, durationMinutes: 15, bufferMinutes: 0, sortOrder: 40, linkServiceTypes: ['MASSAGE'] },
    ],
    retailProducts: [],
  },
  {
    key: 'facials',
    label: 'Facials & Skincare',
    department: 'SPA',
    description: '7 signature facials including brightening, anti-aging, acne & dermaplaning.',
    services: [
      { categoryName: 'Facials & Skincare', categorySortOrder: 20, code: 'FAC-CLASSIC', name: 'Classic Deep Cleansing Facial', description: 'Steam, gentle exfoliation, extractions, mask, and tailored hydration.', treatmentType: 'FACIAL', department: 'SPA', serviceType: 'FACIAL', durationMinutes: 60, bufferMinutes: 15, price: 28000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Facials & Skincare', categorySortOrder: 20, code: 'FAC-HYDRAGLOW', name: 'Hydrating Glow Facial', description: 'Intense moisture infusion with hyaluronic serum for plump, radiant skin.', treatmentType: 'FACIAL', department: 'SPA', serviceType: 'FACIAL', durationMinutes: 60, bufferMinutes: 15, price: 35000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Facials & Skincare', categorySortOrder: 20, code: 'FAC-ANTIAGING', name: 'Anti-Aging Collagen Facial', description: 'Firming peptide massage and collagen mask to smooth fine lines.', treatmentType: 'FACIAL', department: 'SPA', serviceType: 'FACIAL', durationMinutes: 75, bufferMinutes: 15, price: 48000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Facials & Skincare', categorySortOrder: 20, code: 'FAC-VITC', name: 'Vitamin C Brightening Facial', description: 'Antioxidant-rich facial targeting dullness and uneven skin tone.', treatmentType: 'FACIAL', department: 'SPA', serviceType: 'FACIAL', durationMinutes: 60, bufferMinutes: 15, price: 38000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Facials & Skincare', categorySortOrder: 20, code: 'FAC-ACNE', name: 'Clarifying Acne Control Facial', description: 'Deep pore purification and calming mask for blemish-prone skin.', treatmentType: 'FACIAL', department: 'SPA', serviceType: 'FACIAL', durationMinutes: 60, bufferMinutes: 15, price: 34000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Facials & Skincare', categorySortOrder: 20, code: 'FAC-DERMAPLANING', name: 'Dermaplaning Glow Facial', description: 'Gentle blade exfoliation removing dead skin and peach fuzz for smooth radiance.', treatmentType: 'FACIAL', department: 'BEAUTY', serviceType: 'AESTHETIC', durationMinutes: 60, bufferMinutes: 15, price: 42000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Facials & Skincare', categorySortOrder: 20, code: 'FAC-GENTS', name: "Gentlemen's Refresher Facial", description: 'Deep cleanse, soothing shave-zone mask, and mattifying hydration.', treatmentType: 'FACIAL', department: 'SPA', serviceType: 'FACIAL', durationMinutes: 45, bufferMinutes: 10, price: 26000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [
      { code: 'ADD-LED-MASK', name: 'LED Light Therapy Mask', description: 'Targeted red/blue LED skin recovery add-on.', price: 12000, durationMinutes: 15, bufferMinutes: 0, sortOrder: 60, linkServiceTypes: ['FACIAL'] },
    ],
    retailProducts: [],
  },
  {
    key: 'body_treatments',
    label: 'Body Treatments & Scrubs',
    department: 'SPA',
    description: '6 scrubs, wraps, Moroccan Hammam ritual, herbal poultice & back facial.',
    services: [
      { categoryName: 'Body Treatments & Scrubs', categorySortOrder: 30, code: 'BDY-SUGAR-SCRUB', name: 'Sugar & Honey Glow Scrub', description: 'Gentle full-body polish leaving skin silky smooth and nourished.', treatmentType: 'SCRUB', department: 'SPA', serviceType: 'SCRUB', durationMinutes: 45, bufferMinutes: 15, price: 25000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Body Treatments & Scrubs', categorySortOrder: 30, code: 'BDY-COFFEE-SCRUB', name: 'Coffee & Shea Detox Scrub', description: 'Invigorating exfoliation to boost circulation and soften rough texture.', treatmentType: 'SCRUB', department: 'SPA', serviceType: 'SCRUB', durationMinutes: 45, bufferMinutes: 15, price: 28000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Body Treatments & Scrubs', categorySortOrder: 30, code: 'BDY-MUD-WRAP', name: 'Mineral Mud Detox Wrap', description: 'Warm detoxifying clay cocoon to draw impurities and replenish minerals.', treatmentType: 'BODY_TREATMENT', department: 'SPA', serviceType: 'BODY_TREATMENT', durationMinutes: 60, bufferMinutes: 15, price: 38000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Body Treatments & Scrubs', categorySortOrder: 30, code: 'BDY-HAMMAM', name: 'Moroccan Hammam Ritual', description: 'Black soap steam, kessa exfoliation, rhassoul clay mask, and argan hydration.', treatmentType: 'BODY_TREATMENT', department: 'SPA', serviceType: 'BODY_TREATMENT', durationMinutes: 90, bufferMinutes: 20, price: 65000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Body Treatments & Scrubs', categorySortOrder: 30, code: 'BDY-POULTICE', name: 'Herbal Poultice Compress', description: 'Warm steamed botanical bundles applied along muscles to soothe deeply.', treatmentType: 'BODY_TREATMENT', department: 'SPA', serviceType: 'BODY_TREATMENT', durationMinutes: 60, bufferMinutes: 15, price: 42000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Body Treatments & Scrubs', categorySortOrder: 30, code: 'BDY-BACIAL', name: 'Clarifying Back Facial', description: 'Steam, exfoliation, gentle extraction, and hydrating mask for the back.', treatmentType: 'BODY_TREATMENT', department: 'SPA', serviceType: 'BODY_TREATMENT', durationMinutes: 45, bufferMinutes: 15, price: 26000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [],
    retailProducts: [],
  },
  {
    key: 'hydrotherapy',
    label: 'Hydrotherapy & Thermal',
    department: 'SPA',
    description: '4 thermal & water rituals: steam/sauna, jacuzzi, milk bath & cold plunge.',
    services: [
      { categoryName: 'Hydrotherapy & Thermal', categorySortOrder: 40, code: 'HYD-STEAM-SAUNA', name: 'Steam & Sauna Session', description: 'Guided dry sauna or aromatic steam session for detox and muscle ease.', treatmentType: 'HYDROTHERAPY', department: 'SPA', serviceType: 'HYDROTHERAPY', durationMinutes: 45, bufferMinutes: 15, price: 18000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Hydrotherapy & Thermal', categorySortOrder: 40, code: 'HYD-JACUZZI', name: 'Private Jacuzzi Soak', description: 'Relaxing warm hydrotherapy tub soak with bath minerals and refreshments.', treatmentType: 'HYDROTHERAPY', department: 'SPA', serviceType: 'HYDROTHERAPY', durationMinutes: 45, bufferMinutes: 15, price: 25000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Hydrotherapy & Thermal', categorySortOrder: 40, code: 'HYD-HERBAL-BATH', name: 'Botanical Milk & Rose Bath', description: 'Skin-softening soaking ritual infused with rose petals and calming oils.', treatmentType: 'HYDROTHERAPY', department: 'SPA', serviceType: 'HYDROTHERAPY', durationMinutes: 45, bufferMinutes: 15, price: 30000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Hydrotherapy & Thermal', categorySortOrder: 40, code: 'HYD-ICE-BATH', name: 'Cold Plunge / Contrast Therapy', description: 'Alternating heat and cold immersion for athletic recovery and alertness.', treatmentType: 'HYDROTHERAPY', department: 'WELLNESS', serviceType: 'HYDROTHERAPY', durationMinutes: 30, bufferMinutes: 15, price: 22000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [],
    retailProducts: [],
  },
  {
    key: 'rituals',
    label: 'Aromatherapy & Couples Rituals',
    department: 'SPA',
    description: '3 multi-treatment signature packages for couples, executives & bridal VIPs.',
    services: [
      { categoryName: 'Aromatherapy & Couples Rituals', categorySortOrder: 50, code: 'RIT-COUPLES-SUITE', name: 'Couples Sanctuary Retreat', description: 'Body scrub, couples massage, private bath, and light refreshments for two.', treatmentType: 'AROMATHERAPY', department: 'SPA', serviceType: 'AROMATHERAPY', durationMinutes: 120, bufferMinutes: 30, price: 145000, requiresRoomType: 'COUPLE', requiredTherapists: 2, patchTestRequiredHours: null },
      { categoryName: 'Aromatherapy & Couples Rituals', categorySortOrder: 50, code: 'RIT-HALF-DAY', name: 'Executive Half-Day Reset', description: 'Scrub, 60-min deep tissue massage, and express glow facial.', treatmentType: 'BODY_TREATMENT', department: 'SPA', serviceType: 'BODY_TREATMENT', durationMinutes: 150, bufferMinutes: 20, price: 95000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Aromatherapy & Couples Rituals', categorySortOrder: 50, code: 'RIT-BRIDAL-GLOW', name: 'VIP Bridal Glow Ritual', description: 'Full-body polish, aromatherapy massage, and brightening facial prep.', treatmentType: 'AROMATHERAPY', department: 'SPA', serviceType: 'AROMATHERAPY', durationMinutes: 150, bufferMinutes: 20, price: 110000, requiresRoomType: 'VIP', requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [],
    retailProducts: [],
  },
  {
    key: 'hair_salon',
    label: 'Hair Salon & Styling',
    department: 'SALON',
    description: '7 salon treatments (silk press, color, relaxer, keratin, wig install) + mask add-on.',
    services: [
      { categoryName: 'Hair Salon & Styling', categorySortOrder: 60, code: 'HAIR-WASH-BLOW', name: 'Wash & Blow-Dry', description: 'Shampoo, conditioning rinse, and smooth salon blow-dry finish.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 45, bufferMinutes: 10, price: 12000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      {
        categoryName: 'Hair Salon & Styling',
        categorySortOrder: 60,
        code: 'HAIR-SILK-PRESS',
        name: 'Silk Press & Thermal Finish',
        description: 'Cleanse, heat-protectant blowout, and sleek mirror-shine silk press.',
        treatmentType: 'OTHER',
        department: 'SALON',
        serviceType: 'HAIR',
        durationMinutes: 90,
        bufferMinutes: 15,
        price: 25000,
        requiresRoomType: null,
        requiredTherapists: 1,
        patchTestRequiredHours: null,
        variants: [
          { code: 'SHORT', name: 'Short / Medium', durationMinutes: 75, bufferMinutes: 15, price: 22000, isDefault: true, sortOrder: 10 },
          { code: 'LONG', name: 'Long / Thick', durationMinutes: 105, bufferMinutes: 15, price: 30000, isDefault: false, sortOrder: 20 },
        ],
      },
      { categoryName: 'Hair Salon & Styling', categorySortOrder: 60, code: 'HAIR-COLOR', name: 'Full Hair Color / Highlights', description: 'Custom gloss, single-process color, or dimensional highlights.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 120, bufferMinutes: 15, price: 45000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: 48 },
      { categoryName: 'Hair Salon & Styling', categorySortOrder: 60, code: 'HAIR-RELAXER', name: 'Relaxer / Texturizer Service', description: 'Protective scalp base, gentle relaxer application, neutralize, and style.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 90, bufferMinutes: 15, price: 22000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: 48 },
      { categoryName: 'Hair Salon & Styling', categorySortOrder: 60, code: 'HAIR-KERATIN', name: 'Keratin Smoothing Treatment', description: 'Frizz-control protein smoothing infusion for lasting shine and manageability.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 150, bufferMinutes: 15, price: 65000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Hair Salon & Styling', categorySortOrder: 60, code: 'HAIR-SCALP-DETOX', name: 'Deep Conditioning & Scalp Detox', description: 'Steam mask, exfoliating scalp massage, and moisture seal.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 60, bufferMinutes: 10, price: 18000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Hair Salon & Styling', categorySortOrder: 60, code: 'HAIR-WIG-INSTALL', name: 'Wig Install & Styling', description: 'Secure lace melt/install, customization, and sleek finish.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 90, bufferMinutes: 15, price: 30000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [
      { code: 'ADD-DEEP-COND', name: 'Deep Conditioning Mask', description: 'Intensive protein/moisture hair mask under steam.', price: 8000, durationMinutes: 20, bufferMinutes: 0, sortOrder: 70, linkServiceTypes: ['HAIR'] },
    ],
    retailProducts: [],
  },
  {
    key: 'braids_locs',
    label: 'Braids, Locs & Protective Styles',
    department: 'SALON',
    description: '5 protective styles with Shoulder / Mid-Back / Waist length pricing.',
    services: [
      {
        categoryName: 'Braids, Locs & Protective Styles',
        categorySortOrder: 70,
        code: 'BRD-KNOTLESS',
        name: 'Knotless Box Braids',
        description: 'Lightweight, tension-free knotless braids with neat parting.',
        treatmentType: 'OTHER',
        department: 'SALON',
        serviceType: 'HAIR',
        durationMinutes: 240,
        bufferMinutes: 20,
        price: 45000,
        requiresRoomType: null,
        requiredTherapists: 1,
        patchTestRequiredHours: null,
        variants: [
          { code: 'SHORT', name: 'Shoulder Length', durationMinutes: 180, bufferMinutes: 20, price: 35000, isDefault: false, sortOrder: 10 },
          { code: 'MID', name: 'Mid-Back Length', durationMinutes: 240, bufferMinutes: 20, price: 45000, isDefault: true, sortOrder: 20 },
          { code: 'WAIST', name: 'Waist Length', durationMinutes: 300, bufferMinutes: 20, price: 58000, isDefault: false, sortOrder: 30 },
        ],
      },
      { categoryName: 'Braids, Locs & Protective Styles', categorySortOrder: 70, code: 'BRD-CORNROWS', name: 'Stitch Cornrows / Feed-Ins', description: 'Sleek geometric stitch braids or classic feed-in cornrows.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 120, bufferMinutes: 15, price: 22000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Braids, Locs & Protective Styles', categorySortOrder: 70, code: 'BRD-TWISTS', name: 'Passion / Marley Twists', description: 'Soft protective twists styled neatly to your preferred length.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 180, bufferMinutes: 15, price: 38000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Braids, Locs & Protective Styles', categorySortOrder: 70, code: 'BRD-LOC-RETWT', name: 'Loc Retwist & Style', description: 'Clarifying wash, palm-roll/interlock retwist, and finished styling.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 120, bufferMinutes: 15, price: 25000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Braids, Locs & Protective Styles', categorySortOrder: 70, code: 'BRD-SEWIN', name: 'Sew-In Weave Install', description: 'Protective braid foundation, secure track install, and blended finish.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 180, bufferMinutes: 15, price: 35000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [],
    retailProducts: [],
  },
  {
    key: 'barber',
    label: "Barber & Men's Grooming",
    department: 'BARBER',
    description: '6 cuts, fades, beard grooming & hot towel shave + beard oil add-on.',
    services: [
      { categoryName: "Barber & Men's Grooming", categorySortOrder: 80, code: 'BARB-FADE', name: 'Executive Haircut & Fade', description: 'Precision skin fade or taper cut with razor line-up and rinse.', treatmentType: 'OTHER', department: 'BARBER', serviceType: 'BARBER', durationMinutes: 45, bufferMinutes: 10, price: 8000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: "Barber & Men's Grooming", categorySortOrder: 80, code: 'BARB-CUT-BRD', name: 'Cut & Beard Sculpt', description: 'Full haircut paired with beard shaping, conditioning oil, and hot towel.', treatmentType: 'OTHER', department: 'BARBER', serviceType: 'BARBER', durationMinutes: 60, bufferMinutes: 10, price: 12000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: "Barber & Men's Grooming", categorySortOrder: 80, code: 'BARB-SHAVE', name: 'Classic Hot Towel Shave', description: 'Rich lather, warm steam towels, straight-razor shave, and soothing balm.', treatmentType: 'OTHER', department: 'BARBER', serviceType: 'BARBER', durationMinutes: 30, bufferMinutes: 10, price: 7000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: "Barber & Men's Grooming", categorySortOrder: 80, code: 'BARB-KIDS', name: 'Kids Haircut', description: 'Gentle, sharp trim tailored for children.', treatmentType: 'OTHER', department: 'BARBER', serviceType: 'BARBER', durationMinutes: 30, bufferMinutes: 10, price: 5000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: "Barber & Men's Grooming", categorySortOrder: 80, code: 'BARB-BEARD', name: 'Beard Trim & Line-Up', description: 'Crisp beard shape, neckline cleanup, and beard butter finish.', treatmentType: 'OTHER', department: 'BARBER', serviceType: 'BARBER', durationMinutes: 20, bufferMinutes: 5, price: 4500, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: "Barber & Men's Grooming", categorySortOrder: 80, code: 'BARB-DYE-MASK', name: 'Beard/Hair Dye & Black Mask', description: 'Natural-tone color enhancement paired with purifying peel-off mask.', treatmentType: 'OTHER', department: 'BARBER', serviceType: 'BARBER', durationMinutes: 45, bufferMinutes: 10, price: 14000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: 48 },
    ],
    addons: [
      { code: 'ADD-HOT-TOWEL', name: 'Hot Towel & Beard Oil', description: 'Warm eucalyptus towel compress and nourishing oil.', price: 4000, durationMinutes: 10, bufferMinutes: 0, sortOrder: 80, linkServiceTypes: ['BARBER'] },
    ],
    retailProducts: [],
  },
  {
    key: 'nails',
    label: 'Nails (Manicure & Pedicure)',
    department: 'NAILS',
    description: '6 manicure, pedicure, BIAB & acrylic services + 4 nail add-ons.',
    services: [
      { categoryName: 'Nails (Manicure & Pedicure)', categorySortOrder: 90, code: 'NAIL-MANI', name: 'Classic Manicure', description: 'Nail shaping, cuticle care, hand massage, and regular polish.', treatmentType: 'OTHER', department: 'NAILS', serviceType: 'NAIL', durationMinutes: 40, bufferMinutes: 10, price: 10000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Nails (Manicure & Pedicure)', categorySortOrder: 90, code: 'NAIL-GEL-MANI', name: 'Gel Polish Manicure', description: 'Cuticle prep, shaping, and long-wear UV/LED cured gel polish.', treatmentType: 'OTHER', department: 'NAILS', serviceType: 'NAIL', durationMinutes: 50, bufferMinutes: 10, price: 15000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Nails (Manicure & Pedicure)', categorySortOrder: 90, code: 'NAIL-PEDI', name: 'Classic Pedicure', description: 'Warm soak, callus buffing, cuticle care, foot massage, and polish.', treatmentType: 'OTHER', department: 'NAILS', serviceType: 'NAIL', durationMinutes: 45, bufferMinutes: 10, price: 13000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Nails (Manicure & Pedicure)', categorySortOrder: 90, code: 'NAIL-SPA-PEDI', name: 'Deluxe Jelly Spa Pedicure', description: 'Aromatic jelly soak, scrub, hydrating mask, extended massage, and gel polish.', treatmentType: 'OTHER', department: 'NAILS', serviceType: 'NAIL', durationMinutes: 75, bufferMinutes: 10, price: 24000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      {
        categoryName: 'Nails (Manicure & Pedicure)',
        categorySortOrder: 90,
        code: 'NAIL-ACRYLIC',
        name: 'Acrylic Nail Extensions',
        description: 'Sculpted full set with custom shape and gel polish finish.',
        treatmentType: 'OTHER',
        department: 'NAILS',
        serviceType: 'NAIL',
        durationMinutes: 90,
        bufferMinutes: 15,
        price: 28000,
        requiresRoomType: null,
        requiredTherapists: 1,
        patchTestRequiredHours: null,
        variants: [
          { code: 'SHORT', name: 'Short Length', durationMinutes: 75, bufferMinutes: 15, price: 24000, isDefault: false, sortOrder: 10 },
          { code: 'MEDIUM', name: 'Medium Length', durationMinutes: 90, bufferMinutes: 15, price: 28000, isDefault: true, sortOrder: 20 },
          { code: 'LONG', name: 'Long / XL', durationMinutes: 120, bufferMinutes: 15, price: 36000, isDefault: false, sortOrder: 30 },
        ],
      },
      { categoryName: 'Nails (Manicure & Pedicure)', categorySortOrder: 90, code: 'NAIL-BIAB', name: 'BIAB / Builder Gel Overlay', description: 'Strengthening builder-in-a-bottle overlay over natural nails.', treatmentType: 'OTHER', department: 'NAILS', serviceType: 'NAIL', durationMinutes: 60, bufferMinutes: 10, price: 20000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [
      { code: 'ADD-PARAFFIN', name: 'Warm Paraffin Dip', description: 'Deep-moisture paraffin wax treatment for hands/feet.', price: 8000, durationMinutes: 15, bufferMinutes: 0, sortOrder: 50, linkServiceTypes: ['NAIL'] },
      { code: 'ADD-GEL-SOAKOFF', name: 'Gel Soak-Off / Removal', description: 'Safe acetone wrap removal of previous gel polish.', price: 5000, durationMinutes: 20, bufferMinutes: 0, sortOrder: 90, linkServiceTypes: ['NAIL'] },
      { code: 'ADD-NAIL-ART', name: 'Nail Art (Per Set)', description: 'Custom minimalist art, chrome, or accent stones.', price: 7000, durationMinutes: 15, bufferMinutes: 0, sortOrder: 100, linkServiceTypes: ['NAIL'] },
      { code: 'ADD-FRENCH-TIP', name: 'French Tip Finish', description: 'Crisp classic or colored French tip finish.', price: 4000, durationMinutes: 10, bufferMinutes: 0, sortOrder: 110, linkServiceTypes: ['NAIL'] },
    ],
    retailProducts: [],
  },
  {
    key: 'beauty',
    label: 'Lashes, Brows & Waxing',
    department: 'BEAUTY',
    description: '7 lash, brow & waxing services with Full Set/Infill & 48h patch-test rules.',
    services: [
      {
        categoryName: 'Lashes, Brows & Waxing',
        categorySortOrder: 100,
        code: 'BTY-LASH-CLS',
        name: 'Classic Lash Extensions',
        description: 'Natural-looking 1:1 individual lash extensions for subtle length.',
        treatmentType: 'OTHER',
        department: 'BEAUTY',
        serviceType: 'LASH_BROW',
        durationMinutes: 90,
        bufferMinutes: 15,
        price: 25000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: 48,
        variants: [
          { code: 'FULL', name: 'Full Set', durationMinutes: 90, bufferMinutes: 15, price: 25000, isDefault: true, sortOrder: 10 },
          { code: 'INFILL', name: '2-Week Infill', durationMinutes: 60, bufferMinutes: 15, price: 15000, isDefault: false, sortOrder: 20 },
        ],
      },
      {
        categoryName: 'Lashes, Brows & Waxing',
        categorySortOrder: 100,
        code: 'BTY-LASH-HYB',
        name: 'Hybrid / Volume Lashes',
        description: 'Full, fluffy custom lash set blending classic and volume fans.',
        treatmentType: 'OTHER',
        department: 'BEAUTY',
        serviceType: 'LASH_BROW',
        durationMinutes: 120,
        bufferMinutes: 15,
        price: 35000,
        requiresRoomType: 'SINGLE',
        requiredTherapists: 1,
        patchTestRequiredHours: 48,
        variants: [
          { code: 'FULL', name: 'Full Set', durationMinutes: 120, bufferMinutes: 15, price: 35000, isDefault: true, sortOrder: 10 },
          { code: 'INFILL', name: '2-Week Infill', durationMinutes: 75, bufferMinutes: 15, price: 22000, isDefault: false, sortOrder: 20 },
        ],
      },
      { categoryName: 'Lashes, Brows & Waxing', categorySortOrder: 100, code: 'BTY-BROW-TINT', name: 'Brow Shaping & Tint', description: 'Precision brow mapping, wax/thread shaping, and semi-permanent tint.', treatmentType: 'OTHER', department: 'BEAUTY', serviceType: 'LASH_BROW', durationMinutes: 30, bufferMinutes: 10, price: 12000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: 48 },
      { categoryName: 'Lashes, Brows & Waxing', categorySortOrder: 100, code: 'BTY-BROW-LAM', name: 'Brow Lamination & Lash Lift', description: 'Fluffy lifted brows and curled natural lashes lasting 6–8 weeks.', treatmentType: 'OTHER', department: 'BEAUTY', serviceType: 'LASH_BROW', durationMinutes: 60, bufferMinutes: 10, price: 28000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: 48 },
      { categoryName: 'Lashes, Brows & Waxing', categorySortOrder: 100, code: 'BTY-WAX-LEG', name: 'Full Leg Wax', description: 'Smooth hot/strip wax removal from ankle to upper thigh with soothing lotion.', treatmentType: 'OTHER', department: 'BEAUTY', serviceType: 'WAXING', durationMinutes: 45, bufferMinutes: 10, price: 18000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Lashes, Brows & Waxing', categorySortOrder: 100, code: 'BTY-WAX-UA-BIK', name: 'Underarm & Bikini Wax', description: 'Gentle low-temp wax for sensitive areas with calming aloe finish.', treatmentType: 'OTHER', department: 'BEAUTY', serviceType: 'WAXING', durationMinutes: 30, bufferMinutes: 10, price: 15000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Lashes, Brows & Waxing', categorySortOrder: 100, code: 'BTY-WAX-BRAZ', name: 'Brazilian Wax', description: 'Complete intimate hard-wax service performed hygienically in a private room.', treatmentType: 'OTHER', department: 'BEAUTY', serviceType: 'WAXING', durationMinutes: 40, bufferMinutes: 15, price: 22000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [
      { code: 'ADD-LASH-REMOVAL', name: 'Lash Removal', description: 'Gentle cream removal of existing lash extensions.', price: 6000, durationMinutes: 20, bufferMinutes: 0, sortOrder: 120, linkServiceTypes: ['LASH_BROW'] },
    ],
    retailProducts: [],
  },
  {
    key: 'makeup',
    label: 'Makeup & Bridal',
    department: 'MAKEUP',
    description: '14 soft/full glam, owambe, editorial, men’s grooming & bridal makeup services + 8 add-ons.',
    services: [
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-NATURAL', name: 'Natural / Everyday Makeup', description: 'Fresh no-makeup skin finish ideal for office, brunch, interviews, and corporate portraits.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 45, bufferMinutes: 15, price: 28000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-SOFT', name: 'Soft Glam Makeup', description: 'Natural radiant complexion, soft sculpted eyes, and long-wear finish.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 60, bufferMinutes: 15, price: 35000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-FULL', name: 'Full Glam / Event Makeup', description: 'Statement glam look tailored for parties, shoots, and red-carpet events.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 75, bufferMinutes: 15, price: 50000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-OWAMBE', name: 'Owambe / Traditional Party Glam', description: 'Long-wear full-coverage Nigerian party glam with humidity-proof skin prep and gele-ready base.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 90, bufferMinutes: 15, price: 60000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-BRIDESMAID', name: 'Bridesmaid / Bridal Train Makeup', description: 'Coordinated, photo-ready glam for bridesmaids and bridal party guests (per person; supports group booking).', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 60, bufferMinutes: 15, price: 45000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-MATURE', name: 'Mother of the Bride / Groom Glam', description: 'Hydrating, age-flattering lifting makeup technique designed for mature skin and classic elegance.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 75, bufferMinutes: 15, price: 55000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-TRAD-BRIDE', name: 'Traditional Wedding / Engagement Bride Glam', description: 'Luxury traditional ceremony bridal glam with sweat-proof HD finish, skin prep, and gele-ready contour.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 120, bufferMinutes: 20, price: 140000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-BRIDAL-TRIAL', name: 'Bridal Makeup Trial', description: 'Full consultation and trial application to lock in your wedding day look.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 90, bufferMinutes: 15, price: 65000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-BRIDAL-DAY', name: 'Bridal Wedding Day Glam', description: 'Luxury bridal makeup with skin prep, lashes, and touch-up guidance.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 120, bufferMinutes: 20, price: 150000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-EDITORIAL', name: 'Editorial / Photoshoot / Video Glam', description: 'Camera-ready HD/4K sculpted glam tailored for studio shoots, maternity, birthday, and brand campaigns.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 90, bufferMinutes: 15, price: 75000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-MENS', name: "Men's Grooming & Camera-Ready Makeup", description: 'Invisible matte shine control, blemish concealing, and beard/brow neatening for grooms, TV, and shoots.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 40, bufferMinutes: 15, price: 25000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-TOUCHUP', name: 'Touch-Up & Second Look Change', description: 'On-location complexion refresh, blot, and eye/lip transition for reception or second outfit change.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 45, bufferMinutes: 15, price: 40000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-STANDBY-HALF', name: 'On-Site Makeup Standby (Half Day — 4 hrs)', description: 'Dedicated mobile makeup artist on site for continuous touch-ups, oil control, and photo checks (up to 4 hours).', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 240, bufferMinutes: 20, price: 120000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Makeup & Bridal', categorySortOrder: 110, code: 'MKUP-LESSON', name: 'Personal 1-on-1 Makeup Lesson', description: 'Private hands-on coaching tailored to your features, using your kit plus a personalized product checklist.', treatmentType: 'OTHER', department: 'MAKEUP', serviceType: 'MAKEUP', durationMinutes: 120, bufferMinutes: 15, price: 85000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [
      { code: 'ADD-STRIP-LASH', name: 'Strip Lashes', description: 'Premium faux-mink strip lash application.', price: 5000, durationMinutes: 5, bufferMinutes: 0, sortOrder: 130, linkServiceTypes: ['MAKEUP'] },
      { code: 'ADD-GELE-TYING', name: 'Gele Tying', description: 'Traditional or modern structured gele styling.', price: 10000, durationMinutes: 20, bufferMinutes: 0, sortOrder: 140, linkServiceTypes: ['MAKEUP'] },
      { code: 'ADD-CLUSTER-LASH', name: 'Individual Cluster / Flare Lashes', description: 'Soft layered individual lashes for a natural-to-full custom eye finish.', price: 10000, durationMinutes: 15, bufferMinutes: 0, sortOrder: 145, linkServiceTypes: ['MAKEUP'] },
      { code: 'ADD-HD-PREP', name: 'HD / Sweat-Proof Skin Prep & Setting', description: 'Long-wear gripping primer, hydrating mist, and humidity-resistant lock for all-day events.', price: 8000, durationMinutes: 15, bufferMinutes: 0, sortOrder: 146, linkServiceTypes: ['MAKEUP'] },
      { code: 'ADD-BODY-GLOW', name: 'Body Glow (Collarbone & Décolleté)', description: 'Subtle luminous shimmer blended seamlessly across shoulders, collarbone, and arms.', price: 7000, durationMinutes: 10, bufferMinutes: 0, sortOrder: 147, linkServiceTypes: ['MAKEUP'] },
      { code: 'ADD-GLAM-HAIR', name: 'Basic Hair Styling Pairing (Sleek / Curls)', description: 'Quick sleek ponytail, press, or soft curls paired with your makeup session.', price: 25000, durationMinutes: 40, bufferMinutes: 0, sortOrder: 148, linkServiceTypes: ['MAKEUP'] },
      { code: 'ADD-EARLY-CALL', name: 'Early Morning Callout (Before 7:00 AM)', description: 'Priority pre-7:00 AM dispatch fee for early weddings, shoots, and ceremonies.', price: 15000, durationMinutes: 0, bufferMinutes: 0, sortOrder: 149, linkServiceTypes: ['MAKEUP'] },
      { code: 'ADD-TOUCHUP-KIT', name: 'Mini Makeup Touch-Up Kit', description: 'Take-home blotting sheets, mini lip gloss/sample, and powder puff for event touch-ups.', price: 12000, durationMinutes: 0, bufferMinutes: 0, sortOrder: 150, linkServiceTypes: ['MAKEUP'] },
    ],
    retailProducts: [],
  },
  {
    key: 'wellness',
    label: 'Wellness & Consultations',
    department: 'WELLNESS',
    description: 'Lymphatic drainage, mobility stretch & 2 virtual consultation sessions.',
    services: [
      { categoryName: 'Wellness & Consultations', categorySortOrder: 120, code: 'WELL-LYMPHATIC', name: 'Lymphatic Drainage Massage', description: 'Gentle rhythmic massage supporting circulation and reducing fluid retention.', treatmentType: 'BODY_TREATMENT', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 60, bufferMinutes: 15, price: 42000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Wellness & Consultations', categorySortOrder: 120, code: 'WELL-STRETCH', name: 'Assisted Stretch & Mobility', description: '1-on-1 guided flexibility and joint mobility session for recovery.', treatmentType: 'BODY_TREATMENT', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 45, bufferMinutes: 10, price: 25000, requiresRoomType: 'SINGLE', requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Wellness & Consultations', categorySortOrder: 120, code: 'CONS-SKIN-VIRTUAL', name: 'Virtual Skincare Consultation', description: '1-on-1 online skin assessment and personalized routine plan.', treatmentType: 'OTHER', department: 'WELLNESS', serviceType: 'FACIAL', durationMinutes: 30, bufferMinutes: 5, price: 15000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null, isConsultation: true, consultationTier: 'STANDARD', consultationChannels: ['CHAT', 'VOICE', 'VIDEO'] },
      { categoryName: 'Wellness & Consultations', categorySortOrder: 120, code: 'CONS-HAIR-VIRTUAL', name: 'Virtual Hair & Scalp Consult', description: '1-on-1 online hair health review and treatment recommendations.', treatmentType: 'OTHER', department: 'WELLNESS', serviceType: 'HAIR', durationMinutes: 30, bufferMinutes: 5, price: 12000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null, isConsultation: true, consultationTier: 'STANDARD', consultationChannels: ['CHAT', 'VOICE', 'VIDEO'] },
    ],
    addons: [],
    retailProducts: [],
  },
  {
    key: 'maternity',
    label: 'Maternity & Postnatal Care',
    department: 'WELLNESS',
    description: '5 portable prenatal massage, postpartum recovery & belly binding services.',
    services: [
      { categoryName: 'Maternity & Postnatal Care', categorySortOrder: 125, code: 'MAT-PRENATAL', name: 'Prenatal Side-Lying Massage', description: 'Gentle cushioned prenatal massage easing lower back, hip, and ankle tension (2nd & 3rd trimester).', treatmentType: 'MASSAGE', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 60, bufferMinutes: 15, price: 48000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Maternity & Postnatal Care', categorySortOrder: 125, code: 'MAT-PRENATAL-90', name: 'Deep Relief Prenatal Massage', description: 'Extended full-body maternity massage with gentle scalp, foot, and shoulder tension release.', treatmentType: 'MASSAGE', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 90, bufferMinutes: 20, price: 68000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Maternity & Postnatal Care', categorySortOrder: 125, code: 'MAT-POSTPARTUM', name: 'Postpartum Recovery Massage', description: 'Restorative massage supporting muscle recovery, circulation, and relaxation for new mothers.', treatmentType: 'MASSAGE', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 75, bufferMinutes: 15, price: 55000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Maternity & Postnatal Care', categorySortOrder: 125, code: 'MAT-BELLY-BIND', name: 'Traditional Postpartum Belly Binding', description: 'Gentle abdominal massage followed by supportive traditional wrap binding for postnatal core comfort.', treatmentType: 'BODY_TREATMENT', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 60, bufferMinutes: 15, price: 42000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Maternity & Postnatal Care', categorySortOrder: 125, code: 'MAT-SITZ-CARE', name: 'Postnatal Comfort & Relaxation Ritual', description: 'Calming aromatherapy massage, warm compress shoulder therapy, and hydrating facial refresh at home.', treatmentType: 'BODY_TREATMENT', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 90, bufferMinutes: 20, price: 65000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [],
    retailProducts: [],
  },
  {
    key: 'yoga_recovery',
    label: 'Yoga, Stretch & Recovery',
    department: 'WELLNESS',
    description: '7 private yoga, breathwork, sound bath & sports recovery sessions.',
    services: [
      { categoryName: 'Yoga, Stretch & Recovery', categorySortOrder: 130, code: 'YOG-PRIVATE', name: 'Private 1-on-1 Yoga Session', description: 'Personalized at-home yoga flow tailored to your flexibility, strength, and stress-relief goals.', treatmentType: 'OTHER', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 60, bufferMinutes: 15, price: 35000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Yoga, Stretch & Recovery', categorySortOrder: 130, code: 'YOG-PRENATAL', name: 'Private Prenatal / Postnatal Yoga', description: 'Safe guided breathing, pelvic support, and gentle mobility tailored for expecting or new mothers.', treatmentType: 'OTHER', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 60, bufferMinutes: 15, price: 40000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Yoga, Stretch & Recovery', categorySortOrder: 130, code: 'YOG-COUPLES', name: 'Couples Yoga & Partner Flow', description: 'Restorative partner stretching, breathwork, and mindful relaxation in the comfort of your home.', treatmentType: 'OTHER', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 75, bufferMinutes: 15, price: 58000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Yoga, Stretch & Recovery', categorySortOrder: 130, code: 'REC-BREATH-MED', name: 'Guided Breathwork & Meditation', description: 'Calming nervous-system reset using structured breathwork and mindfulness techniques.', treatmentType: 'OTHER', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 45, bufferMinutes: 10, price: 28000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Yoga, Stretch & Recovery', categorySortOrder: 130, code: 'REC-SOUND-BATH', name: 'Portable Sound Bath Ritual', description: 'Deep acoustic relaxation using portable singing bowls and chimes for stress and sleep recovery.', treatmentType: 'OTHER', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 60, bufferMinutes: 15, price: 55000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Yoga, Stretch & Recovery', categorySortOrder: 130, code: 'REC-SPORTS-STRETCH', name: 'Assisted Sports Recovery & Mobility', description: 'Targeted PNF/assisted stretching and joint decompression for athletes and active clients.', treatmentType: 'BODY_TREATMENT', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 60, bufferMinutes: 15, price: 42000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Yoga, Stretch & Recovery', categorySortOrder: 130, code: 'REC-PERCUSSION', name: 'Deep Percussion & Myofascial Recovery', description: 'Portable percussion gun therapy and targeted myofascial release for tight muscles.', treatmentType: 'BODY_TREATMENT', department: 'WELLNESS', serviceType: 'WELLNESS', durationMinutes: 45, bufferMinutes: 15, price: 36000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [],
    retailProducts: [],
  },
  {
    key: 'head_spa',
    label: 'Head Spa & Scalp Rituals',
    department: 'SALON',
    description: '4 luxury mobile scalp detox, hot oil & follicle revival treatments.',
    services: [
      { categoryName: 'Head Spa & Scalp Rituals', categorySortOrder: 135, code: 'HSP-DETOX', name: 'Japanese-Style Scalp Detox Ritual', description: 'Exfoliating scalp cleanse, botanical serum infusion, and slow meridian head/neck massage.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 60, bufferMinutes: 15, price: 45000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Head Spa & Scalp Rituals', categorySortOrder: 135, code: 'HSP-HOTOIL', name: 'Warm Herbal Oil Scalp & Neck Therapy', description: 'Heated rosemary and botanical oil scalp treatment paired with deep neck and shoulder relief.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 45, bufferMinutes: 15, price: 32000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Head Spa & Scalp Rituals', categorySortOrder: 135, code: 'HSP-DANDRUFF', name: 'Clarifying Anti-Flake Scalp Treatment', description: 'Targeted buildup removal, soothing tea-tree scalp mask, and hydration massage.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 60, bufferMinutes: 15, price: 38000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Head Spa & Scalp Rituals', categorySortOrder: 135, code: 'HSP-GROWTH', name: 'Follicle Revival & Tension Relief', description: 'Circulation-boosting scalp massage with nourishing growth tonic and warm towel wrap.', treatmentType: 'OTHER', department: 'SALON', serviceType: 'HAIR', durationMinutes: 75, bufferMinutes: 15, price: 52000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [],
    retailProducts: [],
  },
  {
    key: 'henna_body_art',
    label: 'Henna & Body Art',
    department: 'BEAUTY',
    description: '5 classic, bridal henna, jagua temporary art & party group sessions.',
    services: [
      { categoryName: 'Henna & Body Art', categorySortOrder: 140, code: 'HEN-SIMPLE', name: 'Simple Hand or Foot Henna', description: 'Clean minimalist natural henna motif on one hand or foot (great for casual events).', treatmentType: 'OTHER', department: 'BEAUTY', serviceType: 'AESTHETIC', durationMinutes: 30, bufferMinutes: 10, price: 18000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Henna & Body Art', categorySortOrder: 140, code: 'HEN-CLASSIC', name: 'Classic Both Hands Henna', description: 'Intricate organic henna designs across both hands (front or back) with aftercare balm.', treatmentType: 'OTHER', department: 'BEAUTY', serviceType: 'AESTHETIC', durationMinutes: 60, bufferMinutes: 15, price: 32000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Henna & Body Art', categorySortOrder: 140, code: 'HEN-BRIDAL', name: 'Bridal Full Arms & Feet Henna', description: 'Detailed custom bridal henna artistry covering arms and feet for weddings and traditional events.', treatmentType: 'OTHER', department: 'BEAUTY', serviceType: 'AESTHETIC', durationMinutes: 180, bufferMinutes: 20, price: 120000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Henna & Body Art', categorySortOrder: 140, code: 'HEN-JAGUA', name: 'Temporary Jagua Tattoo Art', description: 'Safe plant-based dark blue-black temporary body art lasting 10–14 days.', treatmentType: 'OTHER', department: 'BEAUTY', serviceType: 'AESTHETIC', durationMinutes: 45, bufferMinutes: 10, price: 28000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
      { categoryName: 'Henna & Body Art', categorySortOrder: 140, code: 'HEN-PARTY', name: 'Group / Party Henna Session', description: 'Mobile henna artist session for birthdays, bridal showers, and small gatherings (per booking).', treatmentType: 'OTHER', department: 'BEAUTY', serviceType: 'AESTHETIC', durationMinutes: 90, bufferMinutes: 15, price: 65000, requiresRoomType: null, requiredTherapists: 1, patchTestRequiredHours: null },
    ],
    addons: [],
    retailProducts: [],
  },
  {
    key: 'retail',
    label: 'Retail Products',
    department: 'RETAIL',
    description: '20 popular spa oils, skincare serums, hair/beard care & home-spa items.',
    services: [],
    addons: [],
    retailProducts: [
      { sku: 'OIL-LAV-250', name: 'Lavender Massage Oil', brand: 'LodgeCore Spa', variantLabel: '250ml', price: 12000, description: 'Soothing pure lavender aromatherapy massage oil.' },
      { sku: 'OIL-ALM-250', name: 'Sweet Almond Carrier Oil', brand: 'LodgeCore Spa', variantLabel: '250ml', price: 10000, description: 'Lightweight cold-pressed sweet almond skin oil.' },
      { sku: 'OIL-EUC-30', name: 'Eucalyptus Essential Oil', brand: 'LodgeCore Spa', variantLabel: '30ml', price: 8500, description: '100% pure steam-distilled eucalyptus oil for diffusion.' },
      { sku: 'BDY-SHEA-250', name: 'Whipped Shea Butter Body Cream', brand: 'LodgeCore Spa', variantLabel: '250g', price: 9500, description: 'Rich raw Nigerian shea butter whipped for lasting moisture.' },
      { sku: 'BDY-SCRUB-300', name: 'Coffee & Coconut Body Scrub', brand: 'LodgeCore Spa', variantLabel: '300g', price: 11000, description: 'Exfoliating roasted coffee and virgin coconut polish.' },
      { sku: 'BDY-MIST-150', name: 'Rosewater Hydrating Body Mist', brand: 'LodgeCore Spa', variantLabel: '150ml', price: 7500, description: 'Refreshing botanical rosewater mist for body and linen.' },
      { sku: 'SKN-VITC-30', name: 'Vitamin C Brightening Serum', brand: 'Botanica', variantLabel: '30ml', price: 18000, description: 'Stabilized antioxidant serum for radiant, even tone.' },
      { sku: 'SKN-HA-30', name: 'Hyaluronic Acid Hydrating Serum', brand: 'Botanica', variantLabel: '30ml', price: 16500, description: 'Deep moisture-binding serum for plump, dewy skin.' },
      { sku: 'SKN-CLEAN-150', name: 'Gentle Foaming Facial Cleanser', brand: 'Botanica', variantLabel: '150ml', price: 12500, description: 'pH-balanced daily cleanser for all skin types.' },
      { sku: 'SKN-SPF50-50', name: 'Mineral Sunscreen SPF 50', brand: 'Botanica', variantLabel: '50ml', price: 15000, description: 'Lightweight no-white-cast broad-spectrum UV protection.' },
      { sku: 'SKN-CLAY-100', name: 'Detox Clay Face Mask', brand: 'Botanica', variantLabel: '100g', price: 11500, description: 'Purifying kaolin and bentonite pore-refining mask.' },
      { sku: 'SKN-SHEET-5PK', name: 'Collagen Hydrating Sheet Masks', brand: 'Botanica', variantLabel: '5 Pack', price: 9000, description: 'Restorative spa-grade hydrating sheet masks.' },
      { sku: 'HR-SHAMP-300', name: 'Sulfate-Free Moisture Shampoo', brand: 'SilkRoot', variantLabel: '300ml', price: 13000, description: 'Gentle cleansing shampoo ideal for natural and treated hair.' },
      { sku: 'HR-MASK-250', name: 'Deep Repair Hair Mask', brand: 'SilkRoot', variantLabel: '250ml', price: 15000, description: 'Protein and moisture treatment for dry or damaged hair.' },
      { sku: 'HR-ARGAN-100', name: 'Argan Oil Hair Serum', brand: 'SilkRoot', variantLabel: '100ml', price: 14000, description: 'Anti-frizz shine serum infused with pure Moroccan argan oil.' },
      { sku: 'BRB-OIL-50', name: 'Conditioning Beard Oil', brand: 'GroomCraft', variantLabel: '50ml', price: 8500, description: 'Softens coarse beard hair and nourishes skin beneath.' },
      { sku: 'BRB-KIT', name: 'Beard Balm & Boar Brush Kit', brand: 'GroomCraft', variantLabel: '2-Piece', price: 16000, description: 'Daily shaping balm paired with natural bristle brush.' },
      { sku: 'HM-CANDLE', name: 'Soy Aromatherapy Candle', brand: 'LodgeCore Spa', variantLabel: '200g', price: 14000, description: 'Hand-poured calming spa candle (lavender & vanilla).' },
      { sku: 'HM-SALTS-500', name: 'Himalayan Mineral Bath Salts', brand: 'LodgeCore Spa', variantLabel: '500g', price: 9500, description: 'Relaxing mineral soak salts infused with botanicals.' },
      { sku: 'NL-CUTICLE', name: 'Cuticle Repair Oil Pen', brand: 'LodgeCore Nails', variantLabel: '5ml', price: 4500, description: 'Vitamin E and jojoba oil brush pen for healthy nails.' },
    ],
  },
];

export const STARTER_PRESETS: StarterPreset[] = [
  { key: 'full_spa', label: 'Full Spa & Wellness', packKeys: ['massages', 'facials', 'body_treatments', 'hydrotherapy', 'rituals', 'wellness', 'maternity', 'yoga_recovery', 'head_spa', 'retail'] },
  { key: 'salon_beauty', label: 'Salon & Beauty', packKeys: ['hair_salon', 'braids_locs', 'head_spa', 'nails', 'beauty', 'makeup', 'henna_body_art', 'retail'] },
  { key: 'barber', label: 'Barber Shop', packKeys: ['barber', 'retail'] },
  { key: 'everything', label: 'Select All', packKeys: STARTER_PACKS.map((p) => p.key) },
];

export const STARTER_PACK_BY_KEY = new Map(STARTER_PACKS.map((pack) => [pack.key, pack]));

export function buildRetailItemCode(spaLocationId: string, sku: string): string {
  const prefix = spaLocationId.replace(/-/g, '').slice(0, 8).toUpperCase();
  return `SPAR-${prefix}-${sku}`;
}
