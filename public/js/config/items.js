export const SUMMONER_SPELLS = {
  flash: {
    id: 'flash',
    name: 'Tốc Biến',
    icon: '✨',
    cd: 180,
    desc: 'Dịch chuyển tức thời một đoạn ngắn (14m) theo hướng nhìn, vượt tường mỏng.',
  },
  ignite: {
    id: 'ignite',
    name: 'Thiêu Đốt',
    icon: '🔥',
    cd: 120,
    desc: 'Thiêu đốt kẻ địch trong tầm ngắm gây 70–410 sát thương chuẩn trong 5 giây và giảm 40% hồi máu.',
  },
  smite: {
    id: 'smite',
    name: 'Trừng Phạt',
    icon: '⚡',
    cd: 60,
    desc: 'Giáng sét lên quái rừng hoặc lính gây 600–1200 sát thương chuẩn và hồi 15% máu tối đa.',
  },
  heal: {
    id: 'heal',
    name: 'Hồi Máu',
    icon: '💚',
    cd: 150,
    desc: 'Hồi 90–360 Máu cho bản thân và đồng minh gần nhất, tăng 30% tốc chạy trong 1.5 giây.',
  },
  ghost: {
    id: 'ghost',
    name: 'Tăng Tốc',
    icon: '💨',
    cd: 120,
    desc: 'Tăng 35% tốc độ di chuyển trong 8 giây.',
  },
  teleport: {
    id: 'teleport',
    name: 'Dịch Chuyển',
    icon: '🌀',
    cd: 210,
    desc: 'Dịch chuyển về trụ đồng minh gần vị trí tâm ngắm nhất hoặc về Bệ Đá Cổ.',
  },
  barrier: {
    id: 'barrier',
    name: 'Lá Chắn',
    icon: '🛡️',
    cd: 120,
    desc: 'Tạo lá chắn chặn 120–480 sát thương trong 2.5 giây.',
  },
};

export const SPELL_LIST = Object.values(SUMMONER_SPELLS);

export const LEFT_RAIL_CONSUMABLES = [
  null, 'refillable_pot', 'health_pot',
  'farsight_ward', 'oracle_lens', 'stealth_ward',
  'elixir_sorcery', 'elixir_wrath', 'elixir_iron',
  null, null, 'control_ward',
];

export const LEFT_RAIL_BOOTS = [
  'boots_swift', 'boots_sorc', 'boots',
  null, 'boots_greaves', 'boots_lucidity',
  null, 'boots_steel', 'boots_merc',
];

export const ITEMS = [
  {
    "id": "doran_blade",
    "riotId": "1055",
    "cat": "starter",
    "tier": "starter",
    "roles": [
      "marksman",
      "assassin",
      "tank"
    ],
    "stats": {
      "ad": 10,
      "hp": 80,
      "lifeSteal": 0.035
    },
    "desc": "Khởi đầu chuẩn Xạ thủ/Đấu sĩ: +10 AD, +80 Máu, +3.5% Hút máu.",
    "name": "Kiếm Doran",
    "cost": 450,
    "img": "./assets/items/doran_blade.png",
    "from": []
  },
  {
    "id": "doran_ring",
    "riotId": "1056",
    "cat": "starter",
    "tier": "starter",
    "roles": [
      "mage",
      "support"
    ],
    "stats": {
      "ap": 18,
      "hp": 90,
      "mpRegen": 2.0
    },
    "desc": "Khởi đầu chuẩn Pháp sư: +18 AP, +90 Máu, +2 Hồi năng lượng/s.",
    "name": "Nhẫn Doran",
    "cost": 400,
    "img": "./assets/items/doran_ring.png",
    "from": []
  },
  {
    "id": "doran_shield",
    "riotId": "1054",
    "cat": "starter",
    "tier": "starter",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 110,
      "hpRegen": 3.5
    },
    "desc": "Chống cấu rỉa đi đường: +110 Máu, +3.5 Hồi máu/s.",
    "name": "Khiên Doran",
    "cost": 450,
    "img": "./assets/items/doran_shield.png",
    "from": []
  },
  {
    "id": "health_pot",
    "riotId": "2003",
    "cat": "starter",
    "tier": "consumable",
    "roles": [
      "tank",
      "marksman",
      "assassin",
      "mage",
      "support"
    ],
    "consumable": true,
    "active": "heal_pot",
    "stats": {},
    "desc": "Tiêu hao [Phím 1-6]: Hồi 150 Máu trong 10 giây.",
    "name": "Bình Máu",
    "cost": 50,
    "img": "./assets/items/health_pot.png",
    "from": []
  },
  {
    "id": "refillable_pot",
    "riotId": "2031",
    "cat": "starter",
    "tier": "consumable",
    "roles": [
      "tank",
      "marksman",
      "assassin",
      "mage",
      "support"
    ],
    "active": "refillable_pot",
    "cd": 0,
    "charges": 2,
    "stats": {},
    "desc": "Kích hoạt [Phím 1-6] (2 tích trữ): Hồi 125 Máu tức thì, nạp lại đầy khi về bệ đá cổ.",
    "name": "Thuốc Tái Sử Dụng",
    "cost": 150,
    "img": "./assets/items/refillable_pot.png",
    "from": []
  },
  {
    "id": "control_ward",
    "riotId": "2055",
    "cat": "starter",
    "tier": "consumable",
    "roles": [
      "support",
      "tank",
      "mage",
      "marksman",
      "assassin"
    ],
    "consumable": true,
    "active": "control_ward",
    "stats": {},
    "desc": "Tiêu hao [Phím 1-6]: Đặt Mắt Kiểm Soát phát hiện địch tàng hình trong bụi cỏ.",
    "name": "Mắt Kiểm Soát",
    "cost": 75,
    "img": "./assets/items/control_ward.png",
    "from": []
  },
  {
    "id": "stealth_ward",
    "riotId": "3340",
    "cat": "starter",
    "tier": "trinket",
    "roles": [
      "tank",
      "marksman",
      "assassin",
      "mage",
      "support"
    ],
    "trinket": true,
    "stats": {},
    "desc": "Phụ kiện [Phím T]: Đặt Mắt Xanh soi sáng tầm nhìn và bụi cỏ.",
    "name": "Mắt Xanh",
    "cost": 0,
    "img": "./assets/items/stealth_ward.png",
    "from": []
  },
  {
    "id": "oracle_lens",
    "riotId": "3364",
    "cat": "starter",
    "tier": "trinket",
    "roles": [
      "support",
      "tank",
      "assassin"
    ],
    "trinket": true,
    "stats": {},
    "desc": "Phụ kiện [Phím T]: Máy Quét Oracle phát hiện mắt và kẻ địch ẩn nấp.",
    "name": "Máy Quét Oracle",
    "cost": 0,
    "img": "./assets/items/oracle_lens.png",
    "from": []
  },
  {
    "id": "farsight_ward",
    "riotId": "3363",
    "cat": "starter",
    "tier": "trinket",
    "roles": [
      "marksman",
      "mage"
    ],
    "trinket": true,
    "stats": {},
    "desc": "Phụ kiện [Phím T]: Thấu Kính Viễn Thị kiểm soát tầm nhìn từ xa.",
    "name": "Thấu Kính Viễn Thị",
    "cost": 0,
    "img": "./assets/items/farsight_ward.png",
    "from": []
  },
  {
    "id": "elixir_iron",
    "riotId": "2138",
    "cat": "starter",
    "tier": "consumable",
    "roles": [
      "tank"
    ],
    "elixir": true,
    "stats": {},
    "desc": "Dược phẩm dùng ngay (180s): +300 Máu và +15 Giáp & Kháng phép.",
    "name": "Dược Phẩm Cứng Cáp",
    "cost": 500,
    "img": "./assets/items/elixir_iron.png",
    "from": []
  },
  {
    "id": "elixir_sorcery",
    "riotId": "2139",
    "cat": "starter",
    "tier": "consumable",
    "roles": [
      "mage",
      "support"
    ],
    "elixir": true,
    "stats": {},
    "desc": "Dược phẩm dùng ngay (180s): +50 Sức mạnh Phép thuật và +10 Hồi năng lượng/s.",
    "name": "Dược Phẩm Thuật Pháp",
    "cost": 500,
    "img": "./assets/items/elixir_sorcery.png",
    "from": []
  },
  {
    "id": "elixir_wrath",
    "riotId": "2140",
    "cat": "starter",
    "tier": "consumable",
    "roles": [
      "marksman",
      "assassin"
    ],
    "elixir": true,
    "stats": {},
    "desc": "Dược phẩm dùng ngay (180s): +30 Sức mạnh Công kích và +12% Hút máu.",
    "name": "Dược Phẩm Phẫn Nộ",
    "cost": 500,
    "img": "./assets/items/elixir_wrath.png",
    "from": []
  },
  {
    "id": "boots",
    "riotId": "1001",
    "cat": "boots",
    "tier": "basic",
    "roles": [
      "tank",
      "marksman",
      "assassin",
      "mage",
      "support"
    ],
    "stats": {
      "moveSpeed": 25
    },
    "desc": "+25 Tốc độ di chuyển.",
    "name": "Giày",
    "cost": 300,
    "img": "./assets/items/boots.png",
    "from": []
  },
  {
    "id": "boots_swift",
    "riotId": "3009",
    "cat": "boots",
    "tier": "boots",
    "roles": [
      "support",
      "tank",
      "marksman"
    ],
    "stats": {
      "moveSpeed": 60
    },
    "desc": "+60 Tốc độ di chuyển, cơ động tối đa trên bản đồ.",
    "name": "Giày Bạc",
    "cost": 1000,
    "img": "./assets/items/boots_swift.png",
    "from": [
      "boots"
    ]
  },
  {
    "id": "boots_greaves",
    "riotId": "3006",
    "cat": "boots",
    "tier": "boots",
    "roles": [
      "marksman"
    ],
    "stats": {
      "moveSpeed": 45,
      "attackSpeed": 0.3
    },
    "desc": "+45 Tốc chạy, +30% Tốc độ đánh.",
    "name": "Giày Cuồng Nộ",
    "cost": 1100,
    "img": "./assets/items/boots_greaves.png",
    "from": [
      "boots",
      "comp_1042",
      "comp_1042"
    ]
  },
  {
    "id": "boots_sorc",
    "riotId": "3020",
    "cat": "boots",
    "tier": "boots",
    "roles": [
      "mage"
    ],
    "stats": {
      "moveSpeed": 45,
      "magicPenFlat": 15
    },
    "desc": "+45 Tốc chạy, +15 Xuyên kháng phép.",
    "name": "Giày Pháp Sư",
    "cost": 1100,
    "img": "./assets/items/boots_sorc.png",
    "from": [
      "boots"
    ]
  },
  {
    "id": "boots_steel",
    "riotId": "3047",
    "cat": "boots",
    "tier": "boots",
    "roles": [
      "tank"
    ],
    "stats": {
      "moveSpeed": 45,
      "armor": 25
    },
    "desc": "+45 Tốc chạy, +25 Giáp, giảm 10% ST đòn bắn thường.",
    "name": "Giày Thép Gai",
    "cost": 1200,
    "img": "./assets/items/boots_steel.png",
    "from": [
      "boots",
      "comp_1029"
    ]
  },
  {
    "id": "boots_merc",
    "riotId": "3111",
    "cat": "boots",
    "tier": "boots",
    "roles": [
      "tank",
      "mage",
      "assassin"
    ],
    "stats": {
      "moveSpeed": 45,
      "mr": 25,
      "abilityHaste": 10
    },
    "desc": "+45 Tốc chạy, +25 Kháng phép, +10 Điểm hồi kỹ năng.",
    "name": "Giày Thủy Ngân",
    "cost": 1250,
    "img": "./assets/items/boots_merc.png",
    "from": [
      "boots",
      "comp_1033"
    ]
  },
  {
    "id": "boots_lucidity",
    "riotId": "3158",
    "cat": "boots",
    "tier": "boots",
    "roles": [
      "support",
      "assassin",
      "mage"
    ],
    "stats": {
      "moveSpeed": 45,
      "abilityHaste": 20
    },
    "desc": "+45 Tốc chạy, +20 Điểm hồi kỹ năng.",
    "name": "Giày Khai Sáng Ionia",
    "cost": 900,
    "img": "./assets/items/boots_lucidity.png",
    "from": [
      "boots",
      "comp_2022"
    ]
  },
  {
    "id": "kraken",
    "riotId": "6672",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "marksman"
    ],
    "stats": {
      "ad": 45,
      "attackSpeed": 0.35,
      "critChance": 0.2,
      "moveSpeed": 15
    },
    "passive": "kraken",
    "passiveName": "Đưa Ba",
    "desc": "Nội tại: Mỗi phát bắn thứ 3 gây thêm 60–140 (+35% AD) sát thương chuẩn.",
    "name": "Móc Diệt Thủy Quái",
    "cost": 3000,
    "img": "./assets/items/kraken.png",
    "from": [
      "comp_6690",
      "comp_3051",
      "comp_1043"
    ]
  },
  {
    "id": "infinity_edge",
    "riotId": "3031",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "marksman",
      "assassin"
    ],
    "stats": {
      "ad": 75,
      "critChance": 0.25,
      "critDmg": 0.4
    },
    "desc": "+75 AD, +25% Chí mạng, +40% Sát thương chí mạng.",
    "name": "Vô Cực Kiếm",
    "cost": 3500,
    "img": "./assets/items/infinity_edge.png",
    "from": [
      "comp_1038",
      "comp_1037",
      "comp_1018"
    ]
  },
  {
    "id": "bloodthirster",
    "riotId": "3072",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "marksman",
      "assassin"
    ],
    "stats": {
      "ad": 75,
      "lifeSteal": 0.18
    },
    "desc": "+75 AD, +18% Hút máu toàn phần từ đòn bắn.",
    "name": "Huyết Kiếm",
    "cost": 3400,
    "img": "./assets/items/bloodthirster.png",
    "from": [
      "comp_1038",
      "comp_1037",
      "comp_1053"
    ]
  },
  {
    "id": "botrk",
    "riotId": "3153",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "marksman",
      "tank"
    ],
    "stats": {
      "ad": 40,
      "attackSpeed": 0.25,
      "lifeSteal": 0.1
    },
    "passive": "botrk",
    "passiveName": "Mũi Kiếm Suy Vong",
    "desc": "Đòn bắn gây thêm 7% Máu hiện tại của mục tiêu (ST Vật lý).",
    "name": "Gươm Suy Vong",
    "cost": 3200,
    "img": "./assets/items/botrk.png",
    "from": [
      "comp_1053",
      "comp_1043",
      "comp_1037"
    ]
  },
  {
    "id": "ldr",
    "riotId": "3036",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "marksman"
    ],
    "stats": {
      "ad": 40,
      "critChance": 0.25,
      "armorPenPct": 0.35
    },
    "desc": "+40 AD, +25% Chí mạng, +35% Xuyên giáp.",
    "name": "Nỏ Thần Dominik",
    "cost": 3300,
    "img": "./assets/items/ldr.png",
    "from": [
      "comp_3035",
      "comp_6670"
    ]
  },
  {
    "id": "collector",
    "riotId": "6676",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "assassin",
      "marksman"
    ],
    "stats": {
      "ad": 55,
      "lethality": 15,
      "critChance": 0.25
    },
    "passive": "collector",
    "passiveName": "Tử Thần & Thuế Máu",
    "desc": "Kết liễu tướng địch dưới 5% máu và nhận thêm +25 Vàng.",
    "name": "Súng Hải Tặc",
    "cost": 3000,
    "img": "./assets/items/collector.png",
    "from": [
      "comp_1037",
      "comp_3134",
      "comp_1018"
    ]
  },
  {
    "id": "phantom_dancer",
    "riotId": "3046",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "marksman",
      "assassin"
    ],
    "stats": {
      "attackSpeed": 0.55,
      "critChance": 0.25,
      "moveSpeed": 28
    },
    "desc": "Tốc độ xả đạn và cơ động cực đại.",
    "name": "Ma Vũ Song Kiếm",
    "cost": 2650,
    "img": "./assets/items/phantom_dancer.png",
    "from": [
      "comp_1042",
      "comp_3086",
      "comp_1042"
    ]
  },
  {
    "id": "youmuu",
    "riotId": "3142",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "assassin"
    ],
    "stats": {
      "ad": 58,
      "lethality": 18,
      "moveSpeed": 20
    },
    "desc": "Sát lực cao cho Sát thủ dồn sát thương.",
    "name": "Kiếm Ma Youmuu",
    "cost": 2800,
    "img": "./assets/items/youmuu.png",
    "from": [
      "comp_3134",
      "comp_6690",
      "comp_1036"
    ]
  },
  {
    "id": "trinity_force",
    "riotId": "3078",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "marksman",
      "tank",
      "assassin"
    ],
    "stats": {
      "ad": 45,
      "hp": 300,
      "attackSpeed": 0.33,
      "abilityHaste": 20,
      "moveSpeed": 15
    },
    "passiveName": "Kiếm Phép",
    "desc": "Tam Hợp Kiếm toàn diện cho Đấu sĩ & Xạ thủ đa dụng.",
    "name": "Tam Hợp Kiếm",
    "cost": 3333,
    "img": "./assets/items/trinity_force.png",
    "from": [
      "comp_3057",
      "comp_3044",
      "comp_3051"
    ]
  },
  {
    "id": "black_cleaver",
    "riotId": "3071",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "tank",
      "assassin"
    ],
    "stats": {
      "ad": 50,
      "hp": 400,
      "abilityHaste": 20,
      "armorPenPct": 0.24
    },
    "passiveName": "Khắc Cốt",
    "desc": "Vừa tăng Máu/AD vừa xuyên Giáp chống đội hình Đỡ đòn.",
    "name": "Rìu Đen",
    "cost": 3000,
    "img": "./assets/items/black_cleaver.png",
    "from": [
      "comp_3044",
      "comp_3067",
      "comp_1037"
    ]
  },
  {
    "id": "guardian_angel",
    "riotId": "3026",
    "cat": "ad",
    "tier": "legendary",
    "roles": [
      "marksman",
      "assassin",
      "tank"
    ],
    "stats": {
      "ad": 55,
      "armor": 45
    },
    "passive": "guardian_angel",
    "passiveName": "Giáp Thiên Thần",
    "desc": "Nội tại Cứu Rỗi (hồi 180s): Hồi sinh sau 2s ngưng đọng với 50% Máu tối đa khi nhận sát thương kết liễu.",
    "name": "Giáp Thiên Thần",
    "cost": 3200,
    "img": "./assets/items/guardian_angel.png",
    "from": [
      "comp_2019",
      "comp_1038"
    ]
  },
  {
    "id": "luden",
    "riotId": "6655",
    "cat": "ap",
    "tier": "legendary",
    "roles": [
      "mage"
    ],
    "stats": {
      "ap": 95,
      "mp": 500,
      "abilityHaste": 20
    },
    "passive": "luden",
    "passiveName": "Khai Hỏa",
    "desc": "Chiêu thức trúng đích nổ thêm 70 (+15% AP) ST Phép xung quanh.",
    "name": "Vọng Âm Luden",
    "cost": 2750,
    "img": "./assets/items/luden.png",
    "from": [
      "comp_3802",
      "comp_3145"
    ]
  },
  {
    "id": "rabadon",
    "riotId": "3089",
    "cat": "ap",
    "tier": "legendary",
    "roles": [
      "mage"
    ],
    "stats": {
      "ap": 130
    },
    "passive": "rabadon",
    "passiveName": "Kiệt Tác Ma Pháp",
    "desc": "+130 AP và tăng thêm 35% tổng Sức mạnh Phép thuật.",
    "name": "Mũ Phù Thủy Rabadon",
    "cost": 3500,
    "img": "./assets/items/rabadon.png",
    "from": [
      "comp_1058",
      "comp_1058"
    ]
  },
  {
    "id": "liandry",
    "riotId": "6653",
    "cat": "ap",
    "tier": "legendary",
    "roles": [
      "mage"
    ],
    "stats": {
      "ap": 75,
      "hp": 300
    },
    "passive": "liandry",
    "passiveName": "Hành Hạ",
    "desc": "Chiêu thức thiêu đốt 2% Máu tối đa/giây trong 3 giây.",
    "name": "Mặt Nạ Đọa Đày Liandry",
    "cost": 3000,
    "img": "./assets/items/liandry.png",
    "from": [
      "comp_3147",
      "comp_2508"
    ]
  },
  {
    "id": "zhonya",
    "riotId": "3157",
    "cat": "ap",
    "tier": "legendary",
    "roles": [
      "mage",
      "support"
    ],
    "stats": {
      "ap": 105,
      "armor": 45
    },
    "active": "zhonya",
    "cd": 150,
    "passiveName": "Ngưng Đọng",
    "desc": "Kích hoạt [Phím 1-6]: Ngưng đọng bất tử 2.5 giây (không thể di chuyển/tấn công).",
    "name": "Đồng Hồ Cát Zhonya",
    "cost": 3250,
    "img": "./assets/items/zhonya.png",
    "from": [
      "comp_1058",
      "comp_2420"
    ]
  },
  {
    "id": "void_staff",
    "riotId": "3135",
    "cat": "ap",
    "tier": "legendary",
    "roles": [
      "mage"
    ],
    "stats": {
      "ap": 90,
      "magicPenPct": 0.4
    },
    "desc": "+90 AP, +40% Xuyên kháng phép.",
    "name": "Trượng Hư Vô",
    "cost": 3000,
    "img": "./assets/items/void_staff.png",
    "from": [
      "comp_4630",
      "comp_1026"
    ]
  },
  {
    "id": "nashor",
    "riotId": "3115",
    "cat": "ap",
    "tier": "legendary",
    "roles": [
      "mage",
      "marksman"
    ],
    "stats": {
      "ap": 80,
      "attackSpeed": 0.45,
      "abilityHaste": 15
    },
    "passive": "nashor",
    "passiveName": "Nanh Icathia",
    "desc": "Đòn bắn súng gây thêm 15 (+20% AP) ST Phép.",
    "name": "Nanh Nashor",
    "cost": 2900,
    "img": "./assets/items/nashor.png",
    "from": [
      "comp_1043",
      "comp_1026",
      "comp_3108"
    ]
  },
  {
    "id": "riftmaker",
    "riotId": "4633",
    "cat": "ap",
    "tier": "legendary",
    "roles": [
      "mage"
    ],
    "stats": {
      "ap": 80,
      "hp": 350,
      "abilityHaste": 15,
      "omnivamp": 0.1
    },
    "desc": "+10% Hút máu toàn phần từ mọi nguồn sát thương.",
    "name": "Quyền Trượng Ác Thần",
    "cost": 3100,
    "img": "./assets/items/riftmaker.png",
    "from": [
      "comp_3147",
      "comp_3108"
    ]
  },
  {
    "id": "shadowflame",
    "riotId": "4645",
    "cat": "ap",
    "tier": "legendary",
    "roles": [
      "mage"
    ],
    "stats": {
      "ap": 110,
      "magicPenFlat": 15
    },
    "passive": "shadowflame",
    "passiveName": "Cinderbloom",
    "desc": "Sát thương Phép và Chuẩn lên mục tiêu dưới 35% Máu gây thêm +20% Sát thương chí mạng.",
    "name": "Ngọn Lửa Hắc Hóa",
    "cost": 3200,
    "img": "./assets/items/shadowflame.png",
    "from": [
      "comp_3145",
      "comp_1058"
    ]
  },
  {
    "id": "lich_bane",
    "riotId": "3100",
    "cat": "ap",
    "tier": "legendary",
    "roles": [
      "mage",
      "assassin"
    ],
    "stats": {
      "ap": 100,
      "abilityHaste": 15,
      "moveSpeed": 22
    },
    "passive": "lich_bane",
    "passiveName": "Kiếm Phép",
    "desc": "Sau khi dùng kỹ năng, đòn bắn/đánh tiếp theo gây thêm 75 (+45% AP) ST Phép (hồi 1.5s).",
    "name": "Kiếm Tai Ương",
    "cost": 2900,
    "img": "./assets/items/lich_bane.png",
    "from": [
      "comp_3057",
      "comp_3113",
      "comp_1026"
    ]
  },
  {
    "id": "rylai",
    "riotId": "3116",
    "cat": "ap",
    "tier": "legendary",
    "roles": [
      "mage",
      "support"
    ],
    "stats": {
      "ap": 65,
      "hp": 400
    },
    "passive": "rylai",
    "passiveName": "Băng Giá",
    "desc": "Nội tại Băng Giá: Kỹ năng gây sát thương sẽ làm chậm kẻ địch 25% trong 1.5 giây.",
    "name": "Trượng Pha Lê Rylai",
    "cost": 2600,
    "img": "./assets/items/rylai.png",
    "from": [
      "comp_1026",
      "comp_1011",
      "comp_1052"
    ]
  },
  {
    "id": "sunfire",
    "riotId": "3068",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 450,
      "armor": 50,
      "abilityHaste": 10
    },
    "passive": "sunfire",
    "passiveName": "Hiến Tế",
    "desc": "Thiêu đốt kẻ địch xung quanh mỗi giây gây 22 (+1.5% Máu thêm) ST Phép.",
    "name": "Khiên Thái Dương",
    "cost": 2800,
    "img": "./assets/items/sunfire.png",
    "from": [
      "comp_6660",
      "comp_1031",
      "comp_1028"
    ]
  },
  {
    "id": "thornmail",
    "riotId": "3075",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 300,
      "armor": 75
    },
    "passive": "thornmail",
    "passiveName": "Gai Nhọn",
    "desc": "Phản lại 20 (+15% Giáp thêm) ST Phép khi bị bắn và gây Vết Thương Sâu.",
    "name": "Giáp Gai",
    "cost": 2450,
    "img": "./assets/items/thornmail.png",
    "from": [
      "comp_3076",
      "comp_1031",
      "comp_1028"
    ]
  },
  {
    "id": "warmog",
    "riotId": "3083",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank",
      "support"
    ],
    "stats": {
      "hp": 1000,
      "hpRegen": 12,
      "moveSpeed": 15
    },
    "passive": "warmog",
    "passiveName": "Trái Tim Warmog",
    "desc": "+1000 Máu, hồi phục 5% Máu tối đa/s khi ngoài giao tranh.",
    "name": "Giáp Máu Warmog",
    "cost": 3100,
    "img": "./assets/items/warmog.png",
    "from": [
      "comp_1011",
      "comp_1011",
      "comp_3801"
    ]
  },
  {
    "id": "kaenic",
    "riotId": "2504",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 400,
      "mr": 80,
      "hpRegen": 6
    },
    "desc": "Kháng phép tối thượng chống lại đội hình nhiều Pháp sư.",
    "name": "Vòng Sắt Cổ Tự",
    "cost": 2900,
    "img": "./assets/items/kaenic.png",
    "from": [
      "comp_3211",
      "comp_1057"
    ]
  },
  {
    "id": "sterak",
    "riotId": "3053",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 450,
      "ad": 45
    },
    "passive": "sterak",
    "cd": 90,
    "passiveName": "Bảo Hiểm Ma Pháp",
    "desc": "Nội tại Bảo Hiểm (90s hồi chiêu): Dưới 30% máu nhận lá chắn bằng 60% Máu cộng thêm trong 5s rồi giảm dần.",
    "name": "Móng Vuốt Sterak",
    "cost": 3200,
    "img": "./assets/items/sterak.png",
    "from": [
      "comp_1037",
      "comp_2021",
      "comp_1028"
    ]
  },
  {
    "id": "jaksho",
    "riotId": "6665",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 350,
      "armor": 50,
      "mr": 50
    },
    "passive": "jaksho",
    "desc": "Trong giao tranh kéo dài trên 3s tăng thêm +15% Giáp và Kháng phép cộng dồn.",
    "name": "Jak'Sho, Vỏ Bọc Thích Nghi",
    "cost": 3200,
    "img": "./assets/items/jaksho.png",
    "from": [
      "comp_1011",
      "comp_1031",
      "comp_1057"
    ]
  },
  {
    "id": "heartsteel",
    "riotId": "3084",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 900,
      "hpRegen": 8
    },
    "desc": "Lượng Máu khổng lồ giúp chống chịu bền bỉ tuyến đầu.",
    "name": "Trái Tim Khổng Thần",
    "cost": 3000,
    "img": "./assets/items/heartsteel.png",
    "from": [
      "comp_1011",
      "comp_3801",
      "comp_1011"
    ]
  },
  {
    "id": "spirit_visage",
    "riotId": "3065",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 400,
      "mr": 55,
      "abilityHaste": 10,
      "hpRegen": 6
    },
    "passive": "spirit_visage",
    "desc": "Nội tại Tinh Thần: Tăng +25% hiệu quả mọi lượng hồi máu và lá chắn nhận vào.",
    "name": "Giáp Tâm Linh",
    "cost": 2700,
    "img": "./assets/items/spirit_visage.png",
    "from": [
      "comp_3211",
      "comp_3067"
    ]
  },
  {
    "id": "frozen_heart",
    "riotId": "3110",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank",
      "support"
    ],
    "stats": {
      "armor": 75,
      "mp": 400,
      "abilityHaste": 20
    },
    "passive": "frozen_heart",
    "desc": "Nội tại Tê Tái: Hào quang giảm 20% Tốc độ đánh của tướng địch trong bán kính 10m.",
    "name": "Tim Băng",
    "cost": 2500,
    "img": "./assets/items/frozen_heart.png",
    "from": [
      "comp_3082",
      "comp_3024"
    ]
  },
  {
    "id": "randuin",
    "riotId": "3143",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 350,
      "armor": 75
    },
    "passive": "randuin",
    "desc": "Nội tại Khiên Băng: Giảm 15% sát thương Chí mạng nhận vào từ đòn đánh của kẻ địch.",
    "name": "Khiên Băng Randuin",
    "cost": 2700,
    "img": "./assets/items/randuin.png",
    "from": [
      "comp_3082",
      "comp_1011"
    ]
  },
  {
    "id": "deadmans",
    "riotId": "3742",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 350,
      "armor": 55,
      "moveSpeed": 25
    },
    "passive": "deadmans",
    "desc": "Tích tụ đà di chuyển tăng thêm +25 Tốc chạy và đòn đánh thường gây thêm 40 (+40% AD) ST Vật lý.",
    "name": "Giáp Liệt Sĩ",
    "cost": 2900,
    "img": "./assets/items/deadmans.png",
    "from": [
      "comp_3066",
      "comp_1028",
      "comp_1031"
    ]
  },
  {
    "id": "force_of_nature",
    "riotId": "4401",
    "cat": "tank",
    "tier": "legendary",
    "roles": [
      "tank"
    ],
    "stats": {
      "hp": 400,
      "mr": 60,
      "moveSpeed": 22
    },
    "passive": "force_of_nature",
    "desc": "Khi trúng sát thương Phép nhận +25 Kháng phép và +8% Tốc chạy trong 5 giây.",
    "name": "Giáp Thiên Nhiên",
    "cost": 2800,
    "img": "./assets/items/force_of_nature.png",
    "from": [
      "comp_1057",
      "comp_1028",
      "comp_3066"
    ]
  },
  {
    "id": "redemption",
    "riotId": "3107",
    "cat": "support",
    "tier": "legendary",
    "roles": [
      "support"
    ],
    "stats": {
      "hp": 250,
      "abilityHaste": 15,
      "mpRegen": 4
    },
    "active": "redemption",
    "cd": 75,
    "passiveName": "Can Thiệp",
    "desc": "Kích hoạt [Phím 1-6]: Triệu hồi tia sáng hồi 320 Máu cho đồng minh xung quanh.",
    "name": "Dây Chuyền Chuộc Tội",
    "cost": 2300,
    "img": "./assets/items/redemption.png",
    "from": [
      "comp_3108",
      "comp_3114"
    ]
  },
  {
    "id": "locket",
    "riotId": "3190",
    "cat": "support",
    "tier": "legendary",
    "roles": [
      "support",
      "tank"
    ],
    "stats": {
      "hp": 250,
      "armor": 30,
      "mr": 30,
      "abilityHaste": 10
    },
    "active": "locket",
    "cd": 60,
    "passiveName": "Tận Hiến",
    "desc": "Kích hoạt [Phím 1-6]: Tạo lá chắn 280 cho toàn bộ đồng minh xung quanh.",
    "name": "Dây Chuyền Iron Solari",
    "cost": 2200,
    "img": "./assets/items/locket.png",
    "from": [
      "comp_3067",
      "comp_1029",
      "comp_1033"
    ]
  },
  {
    "id": "ardent",
    "riotId": "3504",
    "cat": "support",
    "tier": "legendary",
    "roles": [
      "support"
    ],
    "stats": {
      "ap": 50,
      "moveSpeed": 18,
      "mpRegen": 4
    },
    "desc": "Tăng cường sức mạnh phép, tốc chạy và hỗ trợ đồng đội.",
    "name": "Lư Hương Sôi Sục",
    "cost": 2200,
    "img": "./assets/items/ardent.png",
    "from": [
      "comp_3113",
      "comp_3114"
    ]
  },
  {
    "id": "shurelya",
    "riotId": "2065",
    "cat": "support",
    "tier": "legendary",
    "roles": [
      "support"
    ],
    "stats": {
      "ap": 50,
      "abilityHaste": 15,
      "moveSpeed": 20,
      "mpRegen": 4
    },
    "desc": "Tăng tốc độ di chuyển và Điểm hồi kỹ năng cho Hỗ trợ cơ động.",
    "name": "Vương Miện Shurelya",
    "cost": 2200,
    "img": "./assets/items/shurelya.png",
    "from": [
      "comp_3113",
      "comp_4642"
    ]
  },
  {
    "id": "staff_water",
    "riotId": "6616",
    "cat": "support",
    "tier": "legendary",
    "roles": [
      "support",
      "mage"
    ],
    "stats": {
      "ap": 45,
      "abilityHaste": 15,
      "mpRegen": 5
    },
    "desc": "Bổ trợ sức mạnh phép thuật và hồi năng lượng.",
    "name": "Trượng Lưu Thủy",
    "cost": 2250,
    "img": "./assets/items/staff_water.png",
    "from": [
      "comp_3108",
      "comp_3114"
    ]
  },
  {
    "id": "mikael",
    "riotId": "3222",
    "cat": "support",
    "tier": "legendary",
    "roles": [
      "support"
    ],
    "stats": {
      "hp": 250,
      "abilityHaste": 15,
      "mpRegen": 5
    },
    "desc": "Gia tăng khả năng trụ đường và hỗ trợ đồng đội.",
    "name": "Chuông Bảo Hộ Mikael",
    "cost": 2300,
    "img": "./assets/items/mikael.png",
    "from": [
      "comp_3067",
      "comp_3114"
    ]
  },
  {
    "id": "comp_1004",
    "riotId": "1004",
    "name": "Bùa Tiên",
    "cat": "support",
    "tier": "basic",
    "roles": [
      "support"
    ],
    "cost": 200,
    "img": "./assets/items/comp_1004.png",
    "stats": {
      "mpRegen": 2.0
    },
    "desc": "Trang bị thành phần (200 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_2022",
    "riotId": "2022",
    "name": "Bụi Lấp Lánh",
    "cat": "tank",
    "tier": "basic",
    "roles": [
      "tank"
    ],
    "cost": 250,
    "img": "./assets/items/comp_2022.png",
    "stats": {
      "abilityHaste": 5
    },
    "desc": "Trang bị thành phần (250 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_1042",
    "riotId": "1042",
    "name": "Dao Găm",
    "cat": "ad",
    "tier": "basic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 250,
    "img": "./assets/items/comp_1042.png",
    "stats": {
      "attackSpeed": 0.1
    },
    "desc": "Trang bị thành phần (250 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_1029",
    "riotId": "1029",
    "name": "Giáp Lụa",
    "cat": "tank",
    "tier": "basic",
    "roles": [
      "tank"
    ],
    "cost": 300,
    "img": "./assets/items/comp_1029.png",
    "stats": {
      "armor": 15
    },
    "desc": "Trang bị thành phần (300 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_1027",
    "riotId": "1027",
    "name": "Lam Ngọc",
    "cat": "ap",
    "tier": "basic",
    "roles": [
      "mage"
    ],
    "cost": 300,
    "img": "./assets/items/comp_1027.png",
    "stats": {
      "mp": 300
    },
    "desc": "Trang bị thành phần (300 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_1006",
    "riotId": "1006",
    "name": "Ngọc Lục Bảo",
    "cat": "tank",
    "tier": "basic",
    "roles": [
      "tank"
    ],
    "cost": 300,
    "img": "./assets/items/comp_1006.png",
    "stats": {
      "hpRegen": 4.0
    },
    "desc": "Trang bị thành phần (300 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_1036",
    "riotId": "1036",
    "name": "Kiếm Dài",
    "cat": "ad",
    "tier": "basic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 350,
    "img": "./assets/items/comp_1036.png",
    "stats": {
      "ad": 10
    },
    "desc": "Trang bị thành phần (350 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_1028",
    "riotId": "1028",
    "name": "Hồng Ngọc",
    "cat": "tank",
    "tier": "basic",
    "roles": [
      "tank"
    ],
    "cost": 400,
    "img": "./assets/items/comp_1028.png",
    "stats": {
      "hp": 150
    },
    "desc": "Trang bị thành phần (400 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_1052",
    "riotId": "1052",
    "name": "Sách Cũ",
    "cat": "ap",
    "tier": "basic",
    "roles": [
      "mage"
    ],
    "cost": 400,
    "img": "./assets/items/comp_1052.png",
    "stats": {
      "ap": 20
    },
    "desc": "Trang bị thành phần (400 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_1033",
    "riotId": "1033",
    "name": "Áo Vải",
    "cat": "tank",
    "tier": "basic",
    "roles": [
      "tank"
    ],
    "cost": 400,
    "img": "./assets/items/comp_1033.png",
    "stats": {
      "mr": 20
    },
    "desc": "Trang bị thành phần (400 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_3114",
    "riotId": "3114",
    "name": "Dị Vật Tai Ương",
    "cat": "support",
    "tier": "epic",
    "roles": [
      "support"
    ],
    "cost": 600,
    "img": "./assets/items/comp_3114.png",
    "stats": {
      "mpRegen": 2.0
    },
    "desc": "Trang bị thành phần (600 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1004"
    ]
  },
  {
    "id": "comp_1018",
    "riotId": "1018",
    "name": "Áo Choàng Tím",
    "cat": "ad",
    "tier": "basic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 600,
    "img": "./assets/items/comp_1018.png",
    "stats": {
      "critChance": 0.15
    },
    "desc": "Trang bị thành phần (600 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_1043",
    "riotId": "1043",
    "name": "Cung Gỗ",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 700,
    "img": "./assets/items/comp_1043.png",
    "stats": {
      "attackSpeed": 0.15
    },
    "desc": "Trang bị thành phần (700 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1042"
    ]
  },
  {
    "id": "comp_6690",
    "riotId": "6690",
    "name": "Lông Đuôi",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 775,
    "img": "./assets/items/comp_6690.png",
    "stats": {
      "ad": 15,
      "moveSpeed": 14
    },
    "desc": "Trang bị thành phần (775 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1036"
    ]
  },
  {
    "id": "comp_1031",
    "riotId": "1031",
    "name": "Giáp Lưới",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank"
    ],
    "cost": 800,
    "img": "./assets/items/comp_1031.png",
    "stats": {
      "armor": 40
    },
    "desc": "Trang bị thành phần (800 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1029"
    ]
  },
  {
    "id": "comp_3067",
    "riotId": "3067",
    "name": "Hỏa Ngọc",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank"
    ],
    "cost": 800,
    "img": "./assets/items/comp_3067.png",
    "stats": {
      "hp": 200,
      "abilityHaste": 10
    },
    "desc": "Trang bị thành phần (800 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1028",
      "comp_2022"
    ]
  },
  {
    "id": "comp_3801",
    "riotId": "3801",
    "name": "Vòng Tay Pha Lê",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank"
    ],
    "cost": 800,
    "img": "./assets/items/comp_3801.png",
    "stats": {
      "hp": 200,
      "hpRegen": 4.0
    },
    "desc": "Trang bị thành phần (800 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1028",
      "comp_1006"
    ]
  },
  {
    "id": "comp_3076",
    "riotId": "3076",
    "name": "Áo Choàng Gai",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank"
    ],
    "cost": 800,
    "img": "./assets/items/comp_3076.png",
    "stats": {
      "armor": 30
    },
    "desc": "Trang bị thành phần (800 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1029",
      "comp_1029"
    ]
  },
  {
    "id": "comp_3066",
    "riotId": "3066",
    "name": "Đai Thanh Thoát",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank",
      "marksman",
      "assassin",
      "mage",
      "support"
    ],
    "cost": 800,
    "img": "./assets/items/comp_3066.png",
    "stats": {
      "hp": 200,
      "moveSpeed": 14
    },
    "desc": "Trang bị thành phần (800 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1028"
    ]
  },
  {
    "id": "comp_1026",
    "riotId": "1026",
    "name": "Gậy Bùng Nổ",
    "cat": "ap",
    "tier": "basic",
    "roles": [
      "mage"
    ],
    "cost": 850,
    "img": "./assets/items/comp_1026.png",
    "stats": {
      "ap": 45
    },
    "desc": "Trang bị thành phần (850 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_3108",
    "riotId": "3108",
    "name": "Sách Quỷ",
    "cat": "ap",
    "tier": "epic",
    "roles": [
      "mage"
    ],
    "cost": 850,
    "img": "./assets/items/comp_3108.png",
    "stats": {
      "ap": 25,
      "abilityHaste": 10
    },
    "desc": "Trang bị thành phần (850 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1052",
      "comp_2022"
    ]
  },
  {
    "id": "comp_1057",
    "riotId": "1057",
    "name": "Áo Choàng Bạc",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank"
    ],
    "cost": 850,
    "img": "./assets/items/comp_1057.png",
    "stats": {
      "mr": 45
    },
    "desc": "Trang bị thành phần (850 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1033"
    ]
  },
  {
    "id": "comp_1037",
    "riotId": "1037",
    "name": "Cuốc Chim",
    "cat": "ad",
    "tier": "basic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 875,
    "img": "./assets/items/comp_1037.png",
    "stats": {
      "ad": 25
    },
    "desc": "Trang bị thành phần (875 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_4642",
    "riotId": "4642",
    "name": "Gương Thần Bandle",
    "cat": "ap",
    "tier": "epic",
    "roles": [
      "mage"
    ],
    "cost": 900,
    "img": "./assets/items/comp_4642.png",
    "stats": {
      "ap": 20,
      "mpRegen": 4.0,
      "abilityHaste": 10
    },
    "desc": "Trang bị thành phần (900 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1004",
      "comp_1052",
      "comp_2022"
    ]
  },
  {
    "id": "comp_1053",
    "riotId": "1053",
    "name": "Huyết Trượng",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 900,
    "img": "./assets/items/comp_1053.png",
    "stats": {
      "ad": 15,
      "lifeSteal": 0.07
    },
    "desc": "Trang bị thành phần (900 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1036"
    ]
  },
  {
    "id": "comp_3113",
    "riotId": "3113",
    "name": "Linh Hồn Lạc Lõng",
    "cat": "ap",
    "tier": "epic",
    "roles": [
      "mage"
    ],
    "cost": 900,
    "img": "./assets/items/comp_3113.png",
    "stats": {
      "ap": 30,
      "moveSpeed": 14
    },
    "desc": "Trang bị thành phần (900 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1052"
    ]
  },
  {
    "id": "comp_3024",
    "riotId": "3024",
    "name": "Lá Chắn Mãnh Sư",
    "cat": "ap",
    "tier": "epic",
    "roles": [
      "mage"
    ],
    "cost": 900,
    "img": "./assets/items/comp_3024.png",
    "stats": {
      "mp": 300,
      "armor": 25,
      "abilityHaste": 10
    },
    "desc": "Trang bị thành phần (900 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1029",
      "comp_1027",
      "comp_2022"
    ]
  },
  {
    "id": "comp_3057",
    "riotId": "3057",
    "name": "Thủy Kiếm",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank"
    ],
    "cost": 900,
    "img": "./assets/items/comp_3057.png",
    "stats": {
      "abilityHaste": 10
    },
    "desc": "Trang bị thành phần (900 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_2022"
    ]
  },
  {
    "id": "comp_2508",
    "riotId": "2508",
    "name": "Tro Tàn Định Mệnh",
    "cat": "ap",
    "tier": "epic",
    "roles": [
      "mage"
    ],
    "cost": 900,
    "img": "./assets/items/comp_2508.png",
    "stats": {
      "ap": 30
    },
    "desc": "Trang bị thành phần (900 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1052"
    ]
  },
  {
    "id": "comp_6660",
    "riotId": "6660",
    "name": "Tàn Tích Bami",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank"
    ],
    "cost": 900,
    "img": "./assets/items/comp_6660.png",
    "stats": {
      "hp": 150,
      "abilityHaste": 5
    },
    "desc": "Trang bị thành phần (900 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1028",
      "comp_2022"
    ]
  },
  {
    "id": "comp_1011",
    "riotId": "1011",
    "name": "Đai Khổng Lồ",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank"
    ],
    "cost": 900,
    "img": "./assets/items/comp_1011.png",
    "stats": {
      "hp": 350
    },
    "desc": "Trang bị thành phần (900 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1028"
    ]
  },
  {
    "id": "comp_3134",
    "riotId": "3134",
    "name": "Dao Hung Tàn",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 1000,
    "img": "./assets/items/comp_3134.png",
    "stats": {
      "ad": 20,
      "lethality": 10
    },
    "desc": "Trang bị thành phần (1000 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1036",
      "comp_1036"
    ]
  },
  {
    "id": "comp_3082",
    "riotId": "3082",
    "name": "Giáp Cai Ngục",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank"
    ],
    "cost": 1000,
    "img": "./assets/items/comp_3082.png",
    "stats": {
      "armor": 40
    },
    "desc": "Trang bị thành phần (1000 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1029",
      "comp_1029"
    ]
  },
  {
    "id": "comp_3044",
    "riotId": "3044",
    "name": "Búa Gỗ",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 1100,
    "img": "./assets/items/comp_3044.png",
    "stats": {
      "ad": 15,
      "hp": 200
    },
    "desc": "Trang bị thành phần (1100 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1028",
      "comp_1036"
    ]
  },
  {
    "id": "comp_3145",
    "riotId": "3145",
    "name": "Máy Chuyển Pha Hextech",
    "cat": "ap",
    "tier": "epic",
    "roles": [
      "mage"
    ],
    "cost": 1100,
    "img": "./assets/items/comp_3145.png",
    "stats": {
      "ap": 45
    },
    "desc": "Trang bị thành phần (1100 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1052",
      "comp_1052"
    ]
  },
  {
    "id": "comp_4630",
    "riotId": "4630",
    "name": "Đá Hắc Hóa",
    "cat": "ap",
    "tier": "epic",
    "roles": [
      "mage"
    ],
    "cost": 1100,
    "img": "./assets/items/comp_4630.png",
    "stats": {
      "ap": 25,
      "magicPenPct": 0.13
    },
    "desc": "Trang bị thành phần (1100 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1052"
    ]
  },
  {
    "id": "comp_2019",
    "riotId": "2019",
    "name": "Ấn Thép",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 1100,
    "img": "./assets/items/comp_2019.png",
    "stats": {
      "ad": 15,
      "armor": 30
    },
    "desc": "Trang bị thành phần (1100 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1029",
      "comp_1036",
      "comp_1029"
    ]
  },
  {
    "id": "comp_2021",
    "riotId": "2021",
    "name": "Mũi Khoan",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 1150,
    "img": "./assets/items/comp_2021.png",
    "stats": {
      "ad": 15,
      "hp": 250
    },
    "desc": "Trang bị thành phần (1150 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1036",
      "comp_1028"
    ]
  },
  {
    "id": "comp_3802",
    "riotId": "3802",
    "name": "Bí Chương Thất Truyền",
    "cat": "ap",
    "tier": "epic",
    "roles": [
      "mage"
    ],
    "cost": 1200,
    "img": "./assets/items/comp_3802.png",
    "stats": {
      "ap": 40,
      "mp": 300,
      "abilityHaste": 10
    },
    "desc": "Trang bị thành phần (1200 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1052",
      "comp_1027",
      "comp_2022"
    ]
  },
  {
    "id": "comp_1058",
    "riotId": "1058",
    "name": "Gậy Quá Khổ",
    "cat": "ap",
    "tier": "basic",
    "roles": [
      "mage"
    ],
    "cost": 1200,
    "img": "./assets/items/comp_1058.png",
    "stats": {
      "ap": 65
    },
    "desc": "Trang bị thành phần (1200 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_3051",
    "riotId": "3051",
    "name": "Rìu Nhanh Nhẹn",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 1200,
    "img": "./assets/items/comp_3051.png",
    "stats": {
      "ad": 20,
      "attackSpeed": 0.2
    },
    "desc": "Trang bị thành phần (1200 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1036",
      "comp_1042",
      "comp_1036"
    ]
  },
  {
    "id": "comp_3086",
    "riotId": "3086",
    "name": "Song Kiếm",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 1200,
    "img": "./assets/items/comp_3086.png",
    "stats": {
      "moveSpeed": 14,
      "attackSpeed": 0.15,
      "critChance": 0.15
    },
    "desc": "Trang bị thành phần (1200 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1018",
      "comp_1042"
    ]
  },
  {
    "id": "comp_3211",
    "riotId": "3211",
    "name": "Áo Choàng Ám Ảnh",
    "cat": "tank",
    "tier": "epic",
    "roles": [
      "tank"
    ],
    "cost": 1250,
    "img": "./assets/items/comp_3211.png",
    "stats": {
      "hp": 200,
      "mr": 35,
      "hpRegen": 4.0
    },
    "desc": "Trang bị thành phần (1250 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1028",
      "comp_1033",
      "comp_1006"
    ]
  },
  {
    "id": "comp_6670",
    "riotId": "6670",
    "name": "Bó Tên Ánh Sáng",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 1300,
    "img": "./assets/items/comp_6670.png",
    "stats": {
      "ad": 15,
      "critChance": 0.2
    },
    "desc": "Trang bị thành phần (1300 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1036",
      "comp_1018"
    ]
  },
  {
    "id": "comp_1038",
    "riotId": "1038",
    "name": "Kiếm B.F.",
    "cat": "ad",
    "tier": "basic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 1300,
    "img": "./assets/items/comp_1038.png",
    "stats": {
      "ad": 40
    },
    "desc": "Trang bị thành phần (1300 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": []
  },
  {
    "id": "comp_3147",
    "riotId": "3147",
    "name": "Mặt Nạ Ma Ám",
    "cat": "ap",
    "tier": "epic",
    "roles": [
      "mage"
    ],
    "cost": 1300,
    "img": "./assets/items/comp_3147.png",
    "stats": {
      "ap": 30,
      "hp": 200
    },
    "desc": "Trang bị thành phần (1300 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1052",
      "comp_1028"
    ]
  },
  {
    "id": "comp_3035",
    "riotId": "3035",
    "name": "Cung Xanh",
    "cat": "ad",
    "tier": "epic",
    "roles": [
      "marksman",
      "assassin"
    ],
    "cost": 1450,
    "img": "./assets/items/comp_3035.png",
    "stats": {
      "ad": 20,
      "armorPenPct": 0.18
    },
    "desc": "Trang bị thành phần (1450 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1036",
      "comp_1036"
    ]
  },
  {
    "id": "comp_2420",
    "riotId": "2420",
    "name": "Giáp Tay Seeker",
    "cat": "ap",
    "tier": "epic",
    "roles": [
      "mage"
    ],
    "cost": 1600,
    "img": "./assets/items/comp_2420.png",
    "stats": {
      "ap": 40,
      "armor": 25
    },
    "desc": "Trang bị thành phần (1600 vàng) dùng để ghép nâng cấp trang bị lớn.",
    "from": [
      "comp_1052",
      "comp_1029",
      "comp_1052"
    ]
  }
];

export const ITEM_MAP = Object.fromEntries(ITEMS.map((it) => [it.id, it]));

const BUILDS_INTO_MAP = new Map();
for (const it of ITEMS) {
  for (const cid of it.from || []) {
    if (!BUILDS_INTO_MAP.has(cid)) BUILDS_INTO_MAP.set(cid, []);
    const arr = BUILDS_INTO_MAP.get(cid);
    if (!arr.includes(it)) arr.push(it);
  }
}

export function getBuildsInto(itemId) {
  return BUILDS_INTO_MAP.get(itemId) || [];
}

/**
 * Computes effective gold combine cost & matched inventory indices by matching
 * owned sub-components greedily (each inventory slot matched at most once).
 */
export function getEffectiveItemPurchase(itemId, ownedItems = []) {
  const target = ITEM_MAP[itemId];
  if (!target) return { effectiveCost: 0, consumedIndices: [], ownedCompIds: [] };

  const available = ownedItems.map((id, idx) => ({ id, idx, used: false }));
  const consumedIndices = [];
  const ownedCompIds = [];
  let discount = 0;

  function matchNode(nodeId, depth = 0) {
    const item = ITEM_MAP[nodeId];
    if (!item) return;
    if (depth > 0) {
      const hit = available.find((slot) => !slot.used && slot.id === nodeId);
      if (hit) {
        hit.used = true;
        consumedIndices.push(hit.idx);
        ownedCompIds.push(nodeId);
        discount += item.cost;
        return;
      }
    }
    for (const childId of item.from || []) {
      matchNode(childId, depth + 1);
    }
  }

  matchNode(itemId, 0);
  return {
    effectiveCost: Math.max(0, target.cost - discount),
    consumedIndices,
    ownedCompIds,
  };
}
