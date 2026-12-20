import allCatalogItems from './allCatalogItems.json';

export const MOCK_PRODUCTS = allCatalogItems.map((item) => ({
  id: item.id,
  name: item.name.replace(/\s*#\d+$/, '').trim(),
  price: item.price,
  image: item.image,
  sku: `LVN-${String(item.id).padStart(4, '0')}`,
  description:
    'Բարձրորակ և ստուգված արտադրանք LAVNA տեսականուց՝ նախատեսված ամենօրյա մասնագիտական և կենցաղային աշխատանքների համար։ Հասանելի է պահեստում՝ արագ առաքմամբ Երևանում և մարզերում։'
}));

export const HERO_SLIDES = [
  {
    title: "ԼԱՎԱԳՈՒՅՆ ՆՅՈՒԹԵՐԸ ՁԵՐ ՏԱՆ ՀԱՄԱՐ",
    subtitle:
      "LAVNA-ն միավորում է վստահելի շինարարական լուծումները, վարպետների փորձը և արագ առաքումը՝ յուրաքանչյուր նախագիծ դարձնելով հեշտ ու հուսալի։",
    image: "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=1200&q=80"
  },
  {
    title: "ՊՐՈՖԵՍԻՈՆԱԼ ՈՐԱԿ ԵՎ ՀՈՒՍԱԼԻՈՒԹՅՈՒՆ",
    subtitle:
      "Ավելի քան 480 ընտրված ապրանք պահեստում՝ պատրաստ նույն օրվա առաքման Երևանում և մարզերում։",
    image: "https://images.unsplash.com/photo-1504307651254-35680f356dfd?w=1200&q=80"
  }
];

export const CATALOG_CATEGORIES = [
  {
    id: 'all',
    name: 'Բոլոր ապրանքները',
    nameEn: 'All Products',
    nameRu: 'Все товары',
    keywords: [],
    subcategories: [
      'Շինարարական նյութեր',
      'Էլեկտրոտեխնիկա',
      'Ինժեներական սանտեխնիկա',
      'Սանտեխնիկա',
      'Գործիքներ',
      'Ամրացումներ',
      'Մետաղական սանտեխնիկա',
      'Օդափոխում',
      'Գազամատակարարում',
      'Ջեռուցում',
      'Վերջնական հարդարում'
    ],
    subcategoriesEn: [
      'Construction Materials',
      'Electrical',
      'Engineering Plumbing',
      'Plumbing',
      'Tools',
      'Fasteners',
      'Metal Plumbing',
      'Ventilation',
      'Gas Supply',
      'Heating',
      'Final Finishing'
    ],
    subcategoriesRu: [
      'Строительные материалы',
      'Электрика',
      'Инженерная сантехника',
      'Сантехника',
      'Инструменты',
      'Крепёж',
      'Металлическая сантехника',
      'Вентиляция',
      'Газоснабжение',
      'Отопление',
      'Финишная отделка'
    ]
  },
  {
    id: 'construction',
    name: 'Շինարարական նյութեր',
    nameEn: 'Construction Materials',
    nameRu: 'Строительные материалы',
    keywords: ['շինարարական', 'թաս', 'քանոն', 'մատիտ', 'թել'],
    subcategories: [
      'Ցեմենտ և չոր շաղախներ',
      'Գիպսակարդոն և պրոֆիլներ',
      'Ջերմա և հիդրոմեկուսացում',
      'Թասեր և շինարարական տարաներ',
      'Չափիչ և նշագծման նյութեր'
    ],
    subcategoriesEn: [
      'Cement & Dry Mixes',
      'Drywall & Profiles',
      'Thermal & Waterproofing',
      'Buckets & Construction Tubs',
      'Measuring & Marking Tools'
    ],
    subcategoriesRu: [
      'Цемент и сухие смеси',
      'Гипсокартон и профили',
      'Тепло- и гидроизоляция',
      'Тазы и строительные ёмкости',
      'Измерительные и разметочные материалы'
    ]
  },
  {
    id: 'electrical',
    name: 'Էլեկտրոտեխնիկա',
    nameEn: 'Electrical',
    nameRu: 'Электрика',
    keywords: ['մալուխ', 'լար', 'անջատիչ', 'վարդակ', 'կապ'],
    subcategories: [
      'Մալուխներ և լարեր',
      'Անջատիչներ և վարդակներ',
      'Ավտոմատ անջատիչներ',
      'Մալուխային կապեր և աքսեսուարներ'
    ],
    subcategoriesEn: [
      'Cables & Wires',
      'Switches & Sockets',
      'Circuit Breakers',
      'Cable Ties & Accessories'
    ],
    subcategoriesRu: [
      'Кабели и провода',
      'Выключатели и розетки',
      'Автоматические выключатели',
      'Кабельные стяжки и аксессуары'
    ]
  },
  {
    id: 'engineering-plumbing',
    name: 'Ինժեներական սանտեխնիկա',
    nameEn: 'Engineering Plumbing',
    nameRu: 'Инженерная сантехника',
    keywords: ['խողովակ', 'կցամաս', 'փական', 'կոլեկտոր'],
    subcategories: [
      'Պոլիպրոպիլենային խողովակներ',
      'Կոլեկտորներ և հանգույցներ',
      'Փականներ և կռաններ',
      'Ճնշման չափիչներ և ֆիլտրեր'
    ],
    subcategoriesEn: [
      'Polypropylene Pipes',
      'Manifolds & Assemblies',
      'Valves & Taps',
      'Pressure Gauges & Filters'
    ],
    subcategoriesRu: [
      'Полипропиленовые трубы',
      'Коллекторы и узлы',
      'Краны и клапаны',
      'Манометры и фильтры'
    ]
  },
  {
    id: 'plumbing',
    name: 'Սանտեխնիկա',
    nameEn: 'Plumbing',
    nameRu: 'Сантехника',
    keywords: ['սանտեխնիկա', 'ծորակ', 'խառնիչ', 'սիֆոն'],
    subcategories: [
      'Ծորակներ և խառնիչներ',
      'Լվացարաններ և զուգարանակոնքեր',
      'Սիֆոններ և արտահոսքեր',
      'Լոգասենյակի աքսեսուարներ'
    ],
    subcategoriesEn: [
      'Faucets & Mixers',
      'Sinks & Toilets',
      'Siphons & Drains',
      'Bathroom Accessories'
    ],
    subcategoriesRu: [
      'Смесители и краны',
      'Раковины и унитазы',
      'Сифоны и трапы',
      'Аксессуары для ванной'
    ]
  },
  {
    id: 'tools',
    name: 'Գործիքներ',
    nameEn: 'Tools',
    nameRu: 'Инструменты',
    keywords: ['գործիք', 'նաժովկա', 'հավաքածու', 'dyllu', 'գայլիկոն'],
    subcategories: [
      'Էլեկտրական գործիքներ',
      'Ձեռքի գործիքներ',
      'Գործիքների հավաքածուներ',
      'Սկավառակներ և գայլիկոններ'
    ],
    subcategoriesEn: [
      'Power Tools',
      'Hand Tools',
      'Tool Kits',
      'Discs & Drill Bits'
    ],
    subcategoriesRu: [
      'Электроинструменты',
      'Ручные инструменты',
      'Наборы инструментов',
      'Диски и свёрла'
    ]
  },
  {
    id: 'fasteners',
    name: 'Ամրացումներ',
    nameEn: 'Fasteners',
    nameRu: 'Крепёж',
    keywords: ['պտուտակ', 'անկեր', 'դյուբել', 'հեղույս'],
    subcategories: [
      'Պտուտակներ և ինքնահատիկներ',
      'Անկերներ և դյուբելներ',
      'Հեղույսներ և մանեկներ',
      'Անկյունակներ և թիթեղներ'
    ],
    subcategoriesEn: [
      'Screws & Self-tapping',
      'Anchors & Dowels',
      'Bolts & Nuts',
      'Brackets & Plates'
    ],
    subcategoriesRu: [
      'Шурупы и саморезы',
      'Анкеры и дюбели',
      'Болты и гайки',
      'Уголки и пластины'
    ]
  },
  {
    id: 'metal-plumbing',
    name: 'Մետաղական սանտեխնիկա',
    nameEn: 'Metal Plumbing',
    nameRu: 'Металлическая сантехника',
    keywords: ['չուգուն', 'պողպատ', 'ֆլանեց', 'մետաղական'],
    subcategories: [
      'Չուգունե խողովակներ',
      'Մետաղական կցամասեր',
      'Պողպատե խողովակներ',
      'Եզրակալներ (ֆլանեցներ)',
      'Արույրե կցամասեր',
      'Մետաղական փականներ'
    ],
    subcategoriesEn: [
      'Cast Iron Pipes',
      'Metal Fittings',
      'Steel Pipes',
      'Flanges',
      'Brass Fittings',
      'Metal Valves'
    ],
    subcategoriesRu: [
      'Чугунные трубы',
      'Металлические фитинги',
      'Стальные трубы',
      'Фланцы',
      'Латунные фитинги',
      'Металлические клапаны'
    ]
  },
  {
    id: 'ventilation',
    name: 'Օդափոխում',
    nameEn: 'Ventilation',
    nameRu: 'Вентиляция',
    keywords: ['օդափոխ', 'օդատար'],
    subcategories: [
      'Օդատար խողովակներ',
      'Օդափոխիչներ',
      'Օդափոխման ցանցեր',
      'Կցամասեր և օդաչափեր'
    ],
    subcategoriesEn: [
      'Air Ducts',
      'Exhaust Fans',
      'Ventilation Grilles',
      'Fittings & Dampers'
    ],
    subcategoriesRu: [
      'Воздуховоды',
      'Вентиляторы',
      'Вентиляционные решётки',
      'Фитинги и заслонки'
    ]
  },
  {
    id: 'gas',
    name: 'Գազամատակարարում',
    nameEn: 'Gas Supply',
    nameRu: 'Газоснабжение',
    keywords: ['գազ'],
    subcategories: [
      'Գազի խողովակներ',
      'Գազի փականներ',
      'Կարգավորիչներ և հաշվիչներ',
      'Անվտանգության տվիչներ'
    ],
    subcategoriesEn: [
      'Gas Pipes',
      'Gas Valves',
      'Regulators & Meters',
      'Safety Detectors'
    ],
    subcategoriesRu: [
      'Газовые трубы',
      'Газовые краны',
      'Регуляторы и счётчики',
      'Датчики безопасности'
    ]
  },
  {
    id: 'heating',
    name: 'Ջեռուցում',
    nameEn: 'Heating',
    nameRu: 'Отопление',
    keywords: ['ջեռուց', 'ռադիատոր', 'կաթսա'],
    subcategories: [
      'Կաթսաներ',
      'Ռադիատորներ',
      'Տաք հատակի համակարգեր',
      'Շրջանառու պոմպեր'
    ],
    subcategoriesEn: [
      'Boilers',
      'Radiators',
      'Underfloor Heating',
      'Circulation Pumps'
    ],
    subcategoriesRu: [
      'Котлы',
      'Радиаторы',
      'Системы тёплого пола',
      'Циркуляционные насосы'
    ]
  },
  {
    id: 'finishing',
    name: 'Վերջնական հարդարում',
    nameEn: 'Final Finishing',
    nameRu: 'Финишная отделка',
    keywords: ['ներկ', 'սոսինձ', 'լաք', 'հերմետիկ', 'խոզանակ'],
    subcategories: [
      'Ներկեր և լաքեր',
      'Սոսինձներ և հերմետիկներ',
      'Խոզանակներ և գլանափաթեթներ',
      'Հղկաթուղթ և մաքրող նյութեր'
    ],
    subcategoriesEn: [
      'Paints & Varnishes',
      'Adhesives & Sealants',
      'Brushes & Rollers',
      'Sandpaper & Cleaners'
    ],
    subcategoriesRu: [
      'Краски и лаки',
      'Клеи и герметики',
      'Кисти и валики',
      'Наждачная бумага и очистители'
    ]
  }
];
