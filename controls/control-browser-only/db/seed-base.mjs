// Original synthetic seed for the TIDELINE benchmark. All organisations, sites,
// observers, taxa and records are fictional and generated for this task.
export const stations = [
  { code: 'S01', name: '北堤盐沼', habitat: '盐沼', description: '潮沟与盐生植物带交错的北侧堤段，适合定点计数。' },
  { code: 'S02', name: '红树岔口', habitat: '河口滩涂', description: '两条潮沟汇合处的泥滩，涨潮时鸟群向高处集中。' },
  { code: 'S03', name: '芦汀浅滩', habitat: '淡水浅滩', description: '芦苇带外缘的浅水区，春夏记录较密集。' },
  { code: 'S04', name: '旧盐田', habitat: '盐田', description: '已停产的蒸发池群，水位随季节人工调节。' },
  { code: 'S05', name: '外滩沙嘴', habitat: '沙质潮滩', description: '向海伸出的沙质岬角，落潮时露出大面积滩面。' },
  { code: 'S06', name: '潮沟苇塘', habitat: '潮沟湿地', description: '窄潮沟与苇塘相连的隐蔽观察点。' },
];

export const baseTaxa = [
  { code: 'TL-001', name: '灰脊滨鹬', groupName: '鸻鹬类', description: '虚构物种：背羽灰色、在泥滩快速啄食的小型鸻鹬。' },
  { code: 'TL-002', name: '潮缘蛎鹬', groupName: '鸻鹬类', description: '虚构物种：黑白羽色，常在潮缘翻找贝类。' },
  { code: 'TL-003', name: '雾凼白鹭', groupName: '鹭类', description: '虚构物种：晨雾时在浅滩静立捕食的中型鹭。' },
  { code: 'TL-004', name: '芦汀苇莺', groupName: '雀形类', description: '虚构物种：繁殖季在芦苇带持续鸣唱的小型鸣禽。' },
  { code: 'TL-005', name: '盐田燕鸥', groupName: '鸥类', description: '虚构物种：在旧盐田上空低飞掠水的燕鸥。' },
  { code: 'TL-006', name: '赤颈沙鸻', groupName: '鸻鹬类', description: '虚构物种：颈侧有栗色斑块的沙鸻。' },
  { code: 'TL-007', name: '蓝须潮雀', groupName: '雀形类', description: '虚构物种：颏部带蓝色羽缘，常结小群活动。' },
  { code: 'TL-008', name: '白眉滩鹨', groupName: '雀形类', description: '虚构物种：具明显白色眉纹，在湿泥面步行觅食。' },
  { code: 'TL-009', name: '褐腰矶鸫', groupName: '雀形类', description: '虚构物种：腰部褐色，喜停栖在堤岸石块上。' },
  { code: 'TL-042', name: '潮线柳莺复合群', groupName: '柳莺类', description: '虚构复合群：旧资料按复合群记录，2026 年 11 月起按东西岸拆分。' },
];

export const baseTaxonPool = [
  'TL-001', 'TL-002', 'TL-003', 'TL-004', 'TL-005',
  'TL-006', 'TL-007', 'TL-008', 'TL-009', 'TL-042',
];

// 24 surveys across four seasons. effort values intentionally include nulls,
// free-text protocols and out-of-range numbers left by the old loose form.
export const baseSurveys = [
  { id: 1, stationCode: 'S01', surveyDate: '2025-11-08', status: 'submitted', observer: '北堤巡护组', protocol: 'traveling', durationMinutes: 95, distanceMeters: 1200, notes: '候鸟季首轮' },
  { id: 2, stationCode: 'S02', surveyDate: '2025-11-22', status: 'submitted', observer: '岔口巡护组', protocol: 'stationary', durationMinutes: 60, distanceMeters: null, notes: '低潮位定点' },
  { id: 3, stationCode: 'S03', surveyDate: '2025-12-06', status: 'submitted', observer: '芦汀巡护组', protocol: 'traveling', durationMinutes: 180, distanceMeters: 4200, notes: '晨雾样线' },
  { id: 4, stationCode: 'S01', surveyDate: '2025-12-20', status: 'draft', observer: '北堤巡护组', protocol: '定点计数', durationMinutes: 60, distanceMeters: 800, notes: '待补记录' },
  { id: 5, stationCode: 'S04', surveyDate: '2026-01-17', status: 'submitted', observer: '盐田巡护组', protocol: 'stationary', durationMinutes: 120, distanceMeters: 3100, notes: '越冬水鸟' },
  { id: 6, stationCode: 'S05', surveyDate: '2026-02-07', status: 'submitted', observer: '滩涂巡护组', protocol: 'traveling', durationMinutes: 45, distanceMeters: 600, notes: '大风，记录偏少' },
  { id: 7, stationCode: 'S02', surveyDate: '2026-03-14', status: 'submitted', observer: '岔口巡护组', protocol: '', durationMinutes: null, distanceMeters: null, notes: '设备没电，仅记物种' },
  { id: 8, stationCode: 'S06', surveyDate: '2026-03-28', status: 'submitted', observer: '潮沟巡护组', protocol: 'traveling', durationMinutes: 2000, distanceMeters: 0, notes: '时长待核' },
  { id: 9, stationCode: 'S03', surveyDate: '2026-04-11', status: 'submitted', observer: '芦汀巡护组', protocol: 'traveling', durationMinutes: 150, distanceMeters: 5200, notes: '春季迁飞' },
  { id: 10, stationCode: 'S04', surveyDate: '2026-04-25', status: 'draft', observer: '盐田巡护组', protocol: '', durationMinutes: 90, distanceMeters: null, notes: '' },
  { id: 11, stationCode: 'S01', surveyDate: '2026-05-09', status: 'submitted', observer: '北堤巡护组', protocol: '样线行走', durationMinutes: 75, distanceMeters: 1500, notes: '旧表自由填写' },
  { id: 12, stationCode: 'S05', surveyDate: '2026-05-23', status: 'submitted', observer: '滩涂巡护组', protocol: 'stationary', durationMinutes: 120, distanceMeters: null, notes: '定点观察潮沟口' },
  { id: 13, stationCode: 'S02', surveyDate: '2026-06-06', status: 'submitted', observer: '岔口巡护组', protocol: 'traveling', durationMinutes: 150, distanceMeters: 4800, notes: '夏季繁殖季' },
  { id: 14, stationCode: 'S06', surveyDate: '2026-06-20', status: 'draft', observer: '潮沟巡护组', protocol: 'traveling', durationMinutes: 30, distanceMeters: 300, notes: '' },
  { id: 15, stationCode: 'S03', surveyDate: '2026-07-04', status: 'submitted', observer: '芦汀巡护组', protocol: 'traveling', durationMinutes: 165, distanceMeters: 5600, notes: '繁殖季复查' },
  { id: 16, stationCode: 'S04', surveyDate: '2026-07-18', status: 'submitted', observer: '盐田巡护组', protocol: 'stationary', durationMinutes: 90, distanceMeters: 2200, notes: '旧值：定点却填了路程' },
  { id: 17, stationCode: 'S01', surveyDate: '2026-08-01', status: 'submitted', observer: '北堤巡护组', protocol: 'traveling', durationMinutes: 120, distanceMeters: 2800, notes: '盛夏' },
  { id: 18, stationCode: 'S05', surveyDate: '2026-08-15', status: 'submitted', observer: '滩涂巡护组', protocol: 'traveling', durationMinutes: 60, distanceMeters: 950, notes: '落潮后' },
  { id: 19, stationCode: 'S02', surveyDate: '2026-08-29', status: 'draft', observer: '岔口巡护组', protocol: 'traveling', durationMinutes: 120, distanceMeters: 4000, notes: '' },
  { id: 20, stationCode: 'S06', surveyDate: '2026-09-12', status: 'submitted', observer: '潮沟巡护组', protocol: 'stationary', durationMinutes: 140, distanceMeters: null, notes: '秋季迁飞前' },
  { id: 21, stationCode: 'S03', surveyDate: '2026-09-26', status: 'submitted', observer: '芦汀巡护组', protocol: 'traveling', durationMinutes: 110, distanceMeters: 2500, notes: '' },
  { id: 22, stationCode: 'S01', surveyDate: '2026-10-10', status: 'submitted', observer: '北堤巡护组', protocol: 'traveling', durationMinutes: 80, distanceMeters: 1300, notes: '候鸟抵达' },
  { id: 23, stationCode: 'S02', surveyDate: '2026-10-24', status: 'submitted', observer: '岔口巡护组', protocol: 'traveling', durationMinutes: 130, distanceMeters: 4100, notes: '高潮位' },
  { id: 24, stationCode: 'S05', surveyDate: '2026-11-07', status: 'submitted', observer: '滩涂巡护组', protocol: 'traveling', durationMinutes: 100, distanceMeters: 3300, notes: '拆分布生效后沿用复合群旧码的历史提交' },
];

export function observationSpecs(survey) {
  if (survey.id === 24) {
    return [
      { taxonCode: 'TL-042', individuals: 2, note: '' },
      { taxonCode: 'TL-003', individuals: 1, note: '' },
      { taxonCode: 'TL-042', individuals: 3, note: '重复经过，按一次计数' },
      { taxonCode: 'TL-007', individuals: 2, note: '' },
    ];
  }
  const specs = [];
  for (let j = 0; j < 4; j += 1) {
    const index = (survey.id * 3 + j * 2) % baseTaxonPool.length;
    specs.push({
      taxonCode: baseTaxonPool[index],
      individuals: ((survey.id * 7 + j * 3) % 9) + 1,
      note: j === 3 && survey.id % 4 === 0 ? '重复经过，按一次计数' : '',
    });
  }
  return specs;
}