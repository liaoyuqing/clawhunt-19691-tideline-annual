// Additional synthetic records for the reference release. Surveys 26 and 29 keep
// the retired composite code on purpose: they model historical submissions that
// are never rewritten automatically by the taxonomy split.
export const extraTaxa = [
  { code: 'TL-042A', name: '东岸潮线柳莺', groupName: '柳莺类', description: '虚构子种：繁殖期见于北堤与芦汀东侧的潮线柳莺。', parentCode: 'TL-042', effectiveFrom: '2026-11-01', retiredOn: null },
  { code: 'TL-042B', name: '西岸潮线柳莺', groupName: '柳莺类', description: '虚构子种：繁殖期见于外滩与旧盐田西侧的潮线柳莺。', parentCode: 'TL-042', effectiveFrom: '2026-11-01', retiredOn: null },
];

export const extraSurveys = [
  {
    id: 25, stationCode: 'S01', surveyDate: '2026-11-14', status: 'submitted', observer: '北堤巡护组',
    protocol: 'stationary', durationMinutes: 90, distanceMeters: null, notes: '拆分后首轮定点',
    observations: [
      { taxonCode: 'TL-042A', individuals: 3, breedingCode: 'C1', note: '巢位警戒' },
      { taxonCode: 'TL-001', individuals: 2, breedingCode: 'R1', note: '' },
      { taxonCode: 'TL-002', individuals: 5, breedingCode: 'P1', note: '' },
      { taxonCode: 'TL-042A', individuals: 1, breedingCode: 'P2', note: '同种补充观察' },
    ],
  },
  {
    id: 26, stationCode: 'S03', surveyDate: '2026-11-21', status: 'submitted', observer: '芦汀巡护组',
    protocol: 'traveling', durationMinutes: 130, distanceMeters: 4400, notes: '沿用复合群旧码的历史提交，不自动改写',
    observations: [
      { taxonCode: 'TL-042', individuals: 4, breedingCode: 'R2', note: '' },
      { taxonCode: 'TL-042', individuals: 2, breedingCode: 'C2', note: '' },
      { taxonCode: 'TL-003', individuals: 1, breedingCode: null, note: '' },
      { taxonCode: 'TL-042', individuals: 1, breedingCode: 'P1', note: '' },
    ],
  },
  {
    id: 27, stationCode: 'S05', surveyDate: '2026-12-05', status: 'submitted', observer: '滩涂巡护组',
    protocol: 'stationary', durationMinutes: 60, distanceMeters: null, notes: '拆分后定点',
    observations: [
      { taxonCode: 'TL-004', individuals: 6, breedingCode: 'P2', note: '' },
      { taxonCode: 'TL-005', individuals: 3, breedingCode: 'C1', note: '' },
      { taxonCode: 'TL-042B', individuals: 1, breedingCode: 'C2', note: '' },
      { taxonCode: 'TL-006', individuals: 2, breedingCode: 'R1', note: '' },
    ],
  },
  {
    id: 28, stationCode: 'S02', surveyDate: '2026-10-30', status: 'draft', observer: '岔口巡护组',
    protocol: 'traveling', durationMinutes: 120, distanceMeters: 4000, notes: '跨期草稿：改期后须整体重验',
    observations: [
      { taxonCode: 'TL-042A', individuals: 2, breedingCode: 'R1', note: '草稿中尚未生效的子码，提交应被拒' },
    ],
  },
  {
    id: 29, stationCode: 'S04', surveyDate: '2026-12-12', status: 'submitted', observer: '盐田巡护组',
    protocol: 'traveling', durationMinutes: 1440, distanceMeters: 100000, notes: '边界值样线与历史复合群码',
    observations: [
      { taxonCode: 'TL-042', individuals: 2, breedingCode: 'R1', note: '' },
      { taxonCode: 'TL-007', individuals: 1, breedingCode: 'P1', note: '' },
      { taxonCode: 'TL-008', individuals: 2, breedingCode: null, note: '' },
      { taxonCode: 'TL-042', individuals: 1, breedingCode: 'P2', note: '' },
    ],
  },
  {
    id: 30, stationCode: 'S06', surveyDate: '2026-12-19', status: 'draft', observer: '潮沟巡护组',
    protocol: 'stationary', durationMinutes: 45, distanceMeters: null, notes: '',
    observations: [
      { taxonCode: 'TL-006', individuals: 2, breedingCode: 'R2', note: '' },
    ],
  },
];
