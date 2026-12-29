/**
 * Seeds professionally separated city-level therapist dispatch zones + global courier
 * product shipping zones onto a SpaLocation (defaults to MIA Integrated Wellness Centre).
 *
 * Architecture:
 *   - 30 city/metro zones (`scope: 'BOTH'`): Used for BOTH reachable human therapist
 *     dispatch AND local product delivery. Prevents cross-city/cross-country assignments
 *     (e.g. a Cape Town therapist is never dispatched to Johannesburg; Lagos never to Abuja).
 *   - 19 regional/country tiers (`scope: 'PRODUCT_SHIPPING'`): Used ONLY for courier
 *     retail skincare shipping worldwide (GIGL / DHL Express 2026 0.5–2 kg benchmarks).
 *     Therapist application & dispatch APIs automatically exclude these zones.
 *
 * Total: 49 zones (within API limit of 50; every zone <= 30 matchKeywords).
 *
 * Dry run:
 *   npx tsx packages/db/prisma/seed-spa-global-delivery-zones.ts --dry-run
 *
 * Apply to DB:
 *   DATABASE_URL="postgres://..." APPLY_SPA_GLOBAL_ZONES=1 \
 *     npx tsx packages/db/prisma/seed-spa-global-delivery-zones.ts
 */
import { PrismaClient } from '@prisma/client';
import {
  extractProductDeliveryZones,
  extractTherapistDispatchZones,
  matchSpaDeliveryZone,
  spaDeliveryZoneSchema,
  type SpaDeliveryZone,
} from '@hotel-pms/types';

const DEFAULT_PROPERTY_ID = '95c5bb0e-a419-48fe-992b-d20a44c435f3'; // MIA Integrated Wellness Centre

export const GLOBAL_SPA_DELIVERY_ZONES: SpaDeliveryZone[] = [
  // ── 30 REACHABLE CITY / METRO ZONES (Therapist Dispatch + Local Delivery) ──────────────
  {
    id: 'ng-abuja-metro',
    name: 'Abuja (FCT Metro)',
    deliveryFee: 8500,
    estimatedMinutes: 120,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Abuja',
    matchKeywords: [
      'wuse', 'wuse 2', 'maitama', 'asokoro', 'garki', 'gwarinpa', 'utako', 'jabi',
      'life camp', 'lifecamp', 'katampe', 'mbora', 'kado', 'wuye', 'jahi', 'dawaki',
      'kubwa', 'lugbe', 'lokogoma', 'apo', 'gudu', 'durumi', 'guzape', 'karu',
      'nyanya', 'bwari', 'gwagwalada', 'kuje', 'abuja', 'fct',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ng-lagos-island',
    name: 'Lagos Island (VI, Ikoyi, Lekki, Ajah)',
    deliveryFee: 11000,
    estimatedMinutes: 180,
    travelBufferMinutes: 60,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Lagos Island',
    matchKeywords: [
      'victoria island', 'ikoyi', 'lekki', 'ajah', 'sangotedo', 'banana island',
      'oniru', 'chevron', 'ikate', 'osapa', 'vgc', 'marina lagos', 'obalende', 'lagos island',
      'epe', 'ibeju lekki', 'abraham adesanya',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ng-lagos-mainland',
    name: 'Lagos Mainland (Ikeja, Yaba, Surulere)',
    deliveryFee: 9500,
    estimatedMinutes: 180,
    travelBufferMinutes: 60,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Lagos Mainland',
    matchKeywords: [
      'ikeja', 'surulere', 'yaba', 'gbagada', 'ogba', 'maryland', 'festac', 'magodo',
      'ikorodu', 'apapa', 'oshodi', 'mushin', 'alimosho', 'agege', 'isolo', 'badagry',
      'anthony', 'ojodu', 'berger', 'omole', 'gra ikeja', 'lagos mainland',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ng-port-harcourt',
    name: 'Port Harcourt (Rivers)',
    deliveryFee: 8000,
    estimatedMinutes: 1440,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Port Harcourt',
    matchKeywords: ['port harcourt', 'ph city', 'gra phase 2', 'rumuokoro', 'choba', 'eleme', 'trans amadi', 'peter odili'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ng-ibadan',
    name: 'Ibadan (Oyo)',
    deliveryFee: 8000,
    estimatedMinutes: 1440,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Ibadan',
    matchKeywords: ['ibadan', 'bodija', 'dugbe', 'akobo', 'ring road ibadan', 'oluyole', 'jericho ibadan'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ng-enugu',
    name: 'Enugu Metro',
    deliveryFee: 8000,
    estimatedMinutes: 1440,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Enugu',
    matchKeywords: ['enugu', 'independence layout', 'new haven enugu', 'trans ekulu', 'gra enugu'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ng-kano',
    name: 'Kano Metro',
    deliveryFee: 8000,
    estimatedMinutes: 1440,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Kano',
    matchKeywords: ['kano', 'nasarawa gra kano', 'bompai', 'sabon gari kano', 'hotoro'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ng-kaduna',
    name: 'Kaduna Metro',
    deliveryFee: 8000,
    estimatedMinutes: 1440,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Kaduna',
    matchKeywords: ['kaduna', 'barnawa', 'malali', 'ungwan rimi', 'sabon tasha'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ng-benin-city',
    name: 'Benin City (Edo)',
    deliveryFee: 8000,
    estimatedMinutes: 1440,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Benin City',
    matchKeywords: ['benin city', 'ugbowo', 'sapele road', 'gra benin', 'ring road benin'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ng-uyo',
    name: 'Uyo (Akwa Ibom)',
    deliveryFee: 8000,
    estimatedMinutes: 1440,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Uyo',
    matchKeywords: ['uyo', 'ewet housing', 'shelter afrique', 'orọn road uyo', 'ikot ekpene road'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ng-owerri',
    name: 'Owerri (Imo)',
    deliveryFee: 8000,
    estimatedMinutes: 1440,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Nigeria',
    city: 'Owerri',
    matchKeywords: ['owerri', 'new owerri', 'ekenwunobi', 'ikenegbu', 'world bank housing owerri'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'gh-accra',
    name: 'Accra, Ghana',
    deliveryFee: 25000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Ghana',
    city: 'Accra',
    matchKeywords: ['accra', 'east legon', 'osu', 'airport residential', 'cantonments', 'spintex', 'labone', 'tema'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'za-johannesburg',
    name: 'Johannesburg / Pretoria, South Africa',
    deliveryFee: 42000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'South Africa',
    city: 'Johannesburg',
    matchKeywords: ['johannesburg', 'sandton', 'rosebank', 'midrand', 'fourways', 'randburg', 'pretoria', 'centurion', 'gauteng'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'za-cape-town',
    name: 'Cape Town, South Africa',
    deliveryFee: 42000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'South Africa',
    city: 'Cape Town',
    matchKeywords: ['cape town', 'camps bay', 'sea point', 'claremont', 'constantia', 'century city', 'western cape'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'za-durban',
    name: 'Durban, South Africa',
    deliveryFee: 42000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'South Africa',
    city: 'Durban',
    matchKeywords: ['durban', 'umhlanga', 'ballito', 'morningside durban', 'kwazulu-natal'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ke-nairobi',
    name: 'Nairobi, Kenya',
    deliveryFee: 38000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Kenya',
    city: 'Nairobi',
    matchKeywords: ['nairobi', 'westlands', 'kilimani', 'karen', 'lavington', 'kileleshwa', 'runda'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'rw-kigali',
    name: 'Kigali, Rwanda',
    deliveryFee: 38000,
    estimatedMinutes: null,
    travelBufferMinutes: 30,
    scope: 'BOTH',
    country: 'Rwanda',
    city: 'Kigali',
    matchKeywords: ['kigali', 'nyarutarama', 'kimihurura', 'kacyiru', 'remero'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'eg-cairo',
    name: 'Cairo, Egypt',
    deliveryFee: 40000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Egypt',
    city: 'Cairo',
    matchKeywords: ['cairo', 'new cairo', 'zamalek', 'maadi', 'heliopolis', 'sheikh zayed', 'giza'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'uk-london',
    name: 'London, UK',
    deliveryFee: 55000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'United Kingdom',
    city: 'London',
    matchKeywords: ['london', 'canary wharf', 'mayfair', 'kensington', 'chelsea', 'stratford', 'croydon', 'greenwich', 'wembley'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'uk-manchester',
    name: 'Manchester, UK',
    deliveryFee: 48000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'United Kingdom',
    city: 'Manchester',
    matchKeywords: ['manchester', 'salford', 'didsbury', 'trafford', 'stockport', 'altrincham'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'uk-birmingham',
    name: 'Birmingham, UK',
    deliveryFee: 48000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'United Kingdom',
    city: 'Birmingham',
    matchKeywords: ['birmingham', 'solihull', 'edgbaston', 'wolverhampton', 'coventry'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'us-nyc',
    name: 'New York City Metro, USA',
    deliveryFee: 68000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'United States',
    city: 'New York',
    matchKeywords: ['new york', 'nyc', 'manhattan', 'brooklyn', 'queens', 'bronx', 'staten island', 'jersey city'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'us-houston',
    name: 'Houston, TX, USA',
    deliveryFee: 58000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'United States',
    city: 'Houston',
    matchKeywords: ['houston', 'katy', 'sugar land', 'the woodlands', 'pearland'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'us-atlanta',
    name: 'Atlanta, GA, USA',
    deliveryFee: 58000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'United States',
    city: 'Atlanta',
    matchKeywords: ['atlanta', 'buckhead', 'midtown atlanta', 'sandy springs', 'alpharetta', 'marietta'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'us-dallas',
    name: 'Dallas–Fort Worth, TX, USA',
    deliveryFee: 58000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'United States',
    city: 'Dallas',
    matchKeywords: ['dallas', 'fort worth', 'plano', 'irving', 'frisco', 'arlington tx'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'us-la',
    name: 'Los Angeles, CA, USA',
    deliveryFee: 68000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'United States',
    city: 'Los Angeles',
    matchKeywords: ['los angeles', 'beverly hills', 'santa monica', 'hollywood', 'west hollywood', 'pasadena'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ca-toronto',
    name: 'Toronto (GTA), Canada',
    deliveryFee: 58000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Canada',
    city: 'Toronto',
    matchKeywords: ['toronto', 'mississauga', 'brampton', 'markham', 'vaughan', 'oakville', 'north york', 'scarborough'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ca-vancouver',
    name: 'Vancouver, Canada',
    deliveryFee: 58000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'Canada',
    city: 'Vancouver',
    matchKeywords: ['vancouver', 'burnaby', 'richmond bc', 'surrey bc', 'coquitlam'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ae-dubai',
    name: 'Dubai, UAE',
    deliveryFee: 45000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'United Arab Emirates',
    city: 'Dubai',
    matchKeywords: ['dubai', 'downtown dubai', 'dubai marina', 'jbr', 'business bay', 'palm jumeirah', 'jumeirah', 'deira'],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ae-abu-dhabi',
    name: 'Abu Dhabi, UAE',
    deliveryFee: 45000,
    estimatedMinutes: null,
    travelBufferMinutes: 45,
    scope: 'BOTH',
    country: 'United Arab Emirates',
    city: 'Abu Dhabi',
    matchKeywords: ['abu dhabi', 'saadiyat', 'yas island', 'al reem', 'corniche abu dhabi'],
    postalCodes: [],
    isActive: true,
  },

  // ── 19 GLOBAL PRODUCT SHIPPING TIERS (Courier ONLY — never shown to therapists) ─────────
  {
    id: 'ship-ng-major-cities',
    name: 'Nigeria — Major States Shipping',
    deliveryFee: 6500,
    estimatedMinutes: 1440,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: 'Nigeria',
    city: null,
    matchKeywords: [
      'rivers', 'oyo', 'edo', 'imo', 'akwa ibom', 'cross river', 'calabar', 'asaba',
      'warri', 'delta', 'jos', 'plateau', 'ilorin', 'kwara', 'akure', 'ondo',
      'abeokuta', 'ogun', 'awka', 'onitsha', 'anambra', 'lagos',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-ng-other-states',
    name: 'Nigeria — Nationwide Other States Shipping',
    deliveryFee: 8500,
    estimatedMinutes: 1440,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: 'Nigeria',
    city: null,
    matchKeywords: [
      'abia', 'umuahia', 'aba', 'adamawa', 'bauchi', 'bayelsa', 'yenagoa', 'benue',
      'makurdi', 'borno', 'maiduguri', 'ebonyi', 'abakaliki', 'ekiti', 'ado-ekiti',
      'gombe', 'jigawa', 'katsina', 'kebbi', 'kogi', 'lokoja', 'nasarawa',
      'niger state', 'minna', 'osun', 'osogbo', 'sokoto', 'taraba', 'yobe', 'zamfara',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-west-africa',
    name: 'West Africa (ECOWAS) Shipping',
    deliveryFee: 25000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'ghana', 'kumasi', 'benin republic', 'cotonou', 'togo', 'lome', 'cote d ivoire',
      "cote d'ivoire", 'ivory coast', 'abidjan', 'senegal', 'dakar', 'gambia', 'banjul',
      'guinea', 'conakry', 'guinea-bissau', 'liberia', 'monrovia', 'sierra leone',
      'freetown', 'cabo verde', 'cape verde', 'mali', 'bamako', 'burkina faso',
      'ouagadougou', 'niger', 'mauritania',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-central-africa',
    name: 'Central Africa Shipping',
    deliveryFee: 35000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'cameroon', 'douala', 'yaounde', 'gabon', 'libreville', 'equatorial guinea',
      'malabo', 'republic of the congo', 'congo-brazzaville', 'brazzaville', 'dr congo',
      'democratic republic of the congo', 'kinshasa', 'central african republic',
      'bangui', 'chad', 'ndjamena', 'sao tome and principe', 'sao tome', 'angola', 'luanda',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-east-africa',
    name: 'East Africa & Indian Ocean Shipping',
    deliveryFee: 38000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'kenya', 'mombasa', 'tanzania', 'dar es salaam', 'uganda', 'kampala', 'rwanda',
      'burundi', 'ethiopia', 'addis ababa', 'eritrea', 'djibouti', 'somalia',
      'mogadishu', 'south sudan', 'juba', 'sudan', 'khartoum', 'madagascar',
      'mauritius', 'seychelles', 'comoros',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-southern-africa',
    name: 'Southern Africa Shipping',
    deliveryFee: 42000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'south africa', 'namibia', 'windhoek', 'botswana', 'gaborone', 'zimbabwe',
      'harare', 'zambia', 'lusaka', 'malawi', 'lilongwe', 'mozambique', 'maputo',
      'lesotho', 'maseru', 'eswatini', 'swaziland',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-north-africa',
    name: 'North Africa Shipping',
    deliveryFee: 40000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'egypt', 'alexandria', 'morocco', 'casablanca', 'rabat', 'marrakech',
      'algeria', 'algiers', 'tunisia', 'tunis', 'libya', 'tripoli',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-uk-ireland',
    name: 'United Kingdom & Ireland Shipping',
    deliveryFee: 42000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'united kingdom', 'uk', 'england', 'scotland', 'wales', 'northern ireland',
      'britain', 'great britain', 'leeds', 'glasgow', 'liverpool', 'edinburgh',
      'bristol', 'ireland', 'dublin', 'cork',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-western-europe',
    name: 'Western Europe Shipping',
    deliveryFee: 48000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'france', 'paris', 'lyon', 'germany', 'berlin', 'munich', 'frankfurt', 'hamburg',
      'netherlands', 'amsterdam', 'rotterdam', 'belgium', 'brussels', 'antwerp',
      'luxembourg', 'switzerland', 'zurich', 'geneva', 'austria', 'vienna', 'monaco',
      'liechtenstein',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-northern-europe',
    name: 'Northern Europe Shipping',
    deliveryFee: 50000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'sweden', 'stockholm', 'norway', 'oslo', 'denmark', 'copenhagen', 'finland',
      'helsinki', 'iceland', 'reykjavik', 'estonia', 'tallinn', 'latvia', 'riga',
      'lithuania', 'vilnius',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-southern-europe',
    name: 'Southern Europe Shipping',
    deliveryFee: 48000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'spain', 'madrid', 'barcelona', 'italy', 'rome', 'milan', 'portugal', 'lisbon',
      'porto', 'greece', 'athens', 'malta', 'cyprus', 'andorra', 'san marino',
      'vatican city', 'croatia', 'zagreb', 'slovenia', 'ljubljana',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-eastern-europe',
    name: 'Eastern Europe Shipping',
    deliveryFee: 52000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'poland', 'warsaw', 'romania', 'bucharest', 'czechia', 'czech republic', 'prague',
      'hungary', 'budapest', 'slovakia', 'bulgaria', 'ukraine', 'kyiv', 'belarus',
      'moldova', 'serbia', 'bosnia and herzegovina', 'bosnia', 'montenegro',
      'north macedonia', 'albania', 'kosovo', 'russia', 'moscow',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-north-america',
    name: 'United States & Canada Shipping',
    deliveryFee: 52000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'united states', 'usa', 'us', 'america', 'chicago', 'miami', 'washington dc',
      'texas', 'california', 'florida', 'maryland', 'georgia', 'canada', 'calgary',
      'montreal', 'ottawa', 'ontario', 'alberta',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-middle-east',
    name: 'Middle East Shipping',
    deliveryFee: 45000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'united arab emirates', 'uae', 'sharjah', 'saudi arabia', 'riyadh', 'jeddah',
      'qatar', 'doha', 'kuwait', 'bahrain', 'oman', 'muscat', 'jordan', 'amman',
      'lebanon', 'beirut', 'iraq', 'israel', 'palestine', 'syria', 'yemen', 'iran',
      'turkey', 'istanbul', 'ankara', 'armenia', 'azerbaijan',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-south-asia',
    name: 'South Asia Shipping',
    deliveryFee: 55000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'india', 'mumbai', 'delhi', 'bangalore', 'pakistan', 'karachi', 'lahore',
      'islamabad', 'bangladesh', 'dhaka', 'sri lanka', 'colombo', 'nepal', 'kathmandu',
      'bhutan', 'maldives', 'afghanistan',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-east-asia',
    name: 'East Asia Shipping',
    deliveryFee: 58000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'china', 'beijing', 'shanghai', 'guangzhou', 'shenzhen', 'hong kong', 'macau',
      'taiwan', 'taipei', 'japan', 'tokyo', 'osaka', 'south korea', 'seoul', 'busan',
      'north korea', 'mongolia',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-southeast-central-asia',
    name: 'Southeast & Central Asia Shipping',
    deliveryFee: 58000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'singapore', 'malaysia', 'kuala lumpur', 'indonesia', 'jakarta', 'bali',
      'thailand', 'bangkok', 'vietnam', 'hanoi', 'philippines', 'manila', 'cambodia',
      'laos', 'myanmar', 'brunei', 'timor-leste', 'kazakhstan', 'uzbekistan',
      'kyrgyzstan', 'tajikistan', 'turkmenistan',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-oceania-pacific',
    name: 'Oceania & Pacific Shipping',
    deliveryFee: 65000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'australia', 'sydney', 'melbourne', 'brisbane', 'perth', 'new zealand',
      'auckland', 'wellington', 'papua new guinea', 'fiji', 'samoa', 'tonga',
      'vanuatu', 'solomon islands', 'kiribati', 'tuvalu', 'nauru', 'palau',
      'micronesia', 'marshall islands',
    ],
    postalCodes: [],
    isActive: true,
  },
  {
    id: 'ship-latam-caribbean',
    name: 'Latin America & Caribbean Shipping',
    deliveryFee: 68000,
    estimatedMinutes: null,
    travelBufferMinutes: null,
    scope: 'PRODUCT_SHIPPING',
    country: null,
    city: null,
    matchKeywords: [
      'brazil', 'mexico', 'argentina', 'colombia', 'chile', 'peru', 'venezuela',
      'ecuador', 'bolivia', 'paraguay', 'uruguay', 'guyana', 'suriname', 'panama',
      'costa rica', 'guatemala', 'honduras', 'el salvador', 'nicaragua', 'belize',
      'jamaica', 'trinidad and tobago', 'barbados', 'bahamas', 'cuba',
      'dominican republic', 'haiti', 'dominica', 'saint lucia', 'grenada',
    ],
    postalCodes: [],
    isActive: true,
  },
];

function validateZonesAndCollisions(zones: SpaDeliveryZone[]): void {
  if (zones.length > 50) {
    throw new Error(`Too many zones (${zones.length}); API limit is 50.`);
  }
  const ids = new Set<string>();
  for (const zone of zones) {
    const parsed = spaDeliveryZoneSchema.safeParse(zone);
    if (!parsed.success) {
      throw new Error(`Zone ${zone.id} failed validation: ${parsed.error.message}`);
    }
    if (ids.has(zone.id)) {
      throw new Error(`Duplicate zone id: ${zone.id}`);
    }
    ids.add(zone.id);
  }

  const fakeConfig = { deliveryZones: zones };
  const productZones = extractProductDeliveryZones(fakeConfig);
  const dispatchZones = extractTherapistDispatchZones(fakeConfig);

  // 1. Therapist dispatch MUST NEVER include coarse regional PRODUCT_SHIPPING zones
  for (const z of dispatchZones) {
    if (z.scope === 'PRODUCT_SHIPPING') {
      throw new Error(`PRODUCT_SHIPPING zone leaked into therapist dispatch: ${z.id}`);
    }
  }

  // 2. City-level dispatch tests (verifies South Africa cities stay separate, UK cities stay separate, etc.)
  const dispatchTests: Array<[string, string | null]> = [
    ['12 Adetokunbo Ademola Crescent, Wuse 2, Abuja', 'ng-abuja-metro'],
    ['14 Admiralty Way, Lekki Phase 1, Lagos', 'ng-lagos-island'],
    ['Allen Avenue, Ikeja, Lagos', 'ng-lagos-mainland'],
    ['Sandton City, Johannesburg, South Africa', 'za-johannesburg'],
    ['Sea Point, Cape Town, South Africa', 'za-cape-town'],
    ['Umhlanga, Durban, South Africa', 'za-durban'],
    ['Canary Wharf, London, United Kingdom', 'uk-london'],
    ['Didsbury, Manchester, United Kingdom', 'uk-manchester'],
    ['East Legon, Accra, Ghana', 'gh-accra'],
    ['Dubai Marina, Dubai, UAE', 'ae-dubai'],
    ['South Africa', null], // broad country name alone MUST NOT match a therapist dispatch city
    ['United Kingdom', null],
  ];
  for (const [address, expectedId] of dispatchTests) {
    const res = matchSpaDeliveryZone(dispatchZones, address);
    const actualId = res.zone?.id ?? null;
    if (actualId !== expectedId) {
      throw new Error(
        `Dispatch test failed for "${address}": expected ${expectedId}, got ${actualId} (matches=${res.matches.map((m) => m.id).join(',')})`,
      );
    }
  }

  // 3. Product shipping tests (city wins over region; country falls back to region cleanly)
  const shippingTests: Array<[string, string]> = [
    ['Sea Point, Cape Town, South Africa', 'za-cape-town'],
    ['Stellenbosch, South Africa', 'ship-southern-africa'],
    ['Bucharest, Romania', 'ship-eastern-europe'],
    ['Muscat, Oman', 'ship-middle-east'],
    ['Niamey, Niger', 'ship-west-africa'],
    ['Bamako, Mali', 'ship-west-africa'],
    ['Mogadishu, Somalia', 'ship-east-africa'],
    ['Santo Domingo, Dominican Republic', 'ship-latam-caribbean'],
    ['Roseau, Dominica', 'ship-latam-caribbean'],
    ['Tokyo, Japan', 'ship-east-asia'],
    ['Sydney, Australia', 'ship-oceania-pacific'],
  ];
  for (const [address, expectedId] of shippingTests) {
    const res = matchSpaDeliveryZone(productZones, address);
    if (!res.zone || res.zone.id !== expectedId) {
      throw new Error(
        `Shipping test failed for "${address}": expected ${expectedId}, got ${res.zone?.id ?? 'null'} (matches=${res.matches.map((m) => m.id).join(',')})`,
      );
    }
  }
}

async function main() {
  validateZonesAndCollisions(GLOBAL_SPA_DELIVERY_ZONES);
  const cityCount = GLOBAL_SPA_DELIVERY_ZONES.filter((z) => z.scope !== 'PRODUCT_SHIPPING').length;
  const shippingCount = GLOBAL_SPA_DELIVERY_ZONES.filter((z) => z.scope === 'PRODUCT_SHIPPING').length;
  const totalKeywords = GLOBAL_SPA_DELIVERY_ZONES.reduce((sum, z) => sum + z.matchKeywords.length, 0);
  console.log(
    `Validated ${GLOBAL_SPA_DELIVERY_ZONES.length} zones (${cityCount} city dispatch + ${shippingCount} global shipping, ${totalKeywords} keywords) — zero errors, zero collisions.`,
  );

  if (process.argv.includes('--dry-run')) {
    return;
  }

  if (process.env.APPLY_SPA_GLOBAL_ZONES !== '1') {
    console.log('Set APPLY_SPA_GLOBAL_ZONES=1 and DATABASE_URL to apply to the database.');
    return;
  }

  const propArg = process.argv.find((a) => a.startsWith('--property-id='));
  const propertyId = propArg ? propArg.split('=')[1] : DEFAULT_PROPERTY_ID;

  const prisma = new PrismaClient();
  try {
    const location = await prisma.spaLocation.findFirst({
      where: { propertyId, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!location) {
      throw new Error(`No active SpaLocation found for propertyId=${propertyId}`);
    }
    const existingConfig =
      location.deliveryFeeConfig &&
      typeof location.deliveryFeeConfig === 'object' &&
      !Array.isArray(location.deliveryFeeConfig)
        ? { ...(location.deliveryFeeConfig as Record<string, unknown>) }
        : {};

    delete existingConfig.PRODUCT_DELIVERY;
    existingConfig.deliveryZones = GLOBAL_SPA_DELIVERY_ZONES;

    await prisma.spaLocation.update({
      where: { id: location.id },
      data: { deliveryFeeConfig: existingConfig as any },
    });

    console.log(
      `Seeded ${GLOBAL_SPA_DELIVERY_ZONES.length} zones (${cityCount} city dispatch + ${shippingCount} global shipping) onto SpaLocation ${location.id} (${location.name}).`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
