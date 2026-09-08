const { formatDate, addDays } = require('../utils/date');

// 2026 国庆新疆伊犁自驾：9/24 广州出发，10/5 返回
const TRIP_START = new Date(2026, 8, 24);

function dayOffset(offset) {
  return formatDate(addDays(TRIP_START, offset));
}

function buildXinjiangPlan() {
  return {
    id: 'plan-xinjiang',
    type: 'travel',
    typeLabel: '旅行',
    title: '国庆新疆伊犁自驾',
    note: '不开夜路，不走独库，每天 19:00 前收车。',
    cover: '/assets/covers/xinjiang.png',
    mapImage: '/assets/covers/xinjiang-map.png',
    mapCities: [
      { name: '乌鲁木齐', x: 20, y: 23 },
      { name: '伊宁', x: 50, y: 40 },
      { name: '那拉提', x: 74, y: 57 }
    ],
    startDate: dayOffset(0),
    endDate: dayOffset(11),
    status: 'active',
    statusLabel: '进行中',
    todos: [
      { id: 't1', title: '预订 9/29 唐布拉／种蜂场住宿（必须可免费取消）', owner: 'me', dueDate: dayOffset(-14), done: false },
      { id: 't2', title: '预订 9/28 那拉提住宿', owner: 'me', dueDate: dayOffset(-14), done: false },
      { id: 't3', title: '预订 9/30–10/2 伊宁酒店（同一家连住三晚）', owner: 'me', dueDate: dayOffset(-14), done: false },
      { id: 't4', title: '开售后买 9/25 乌鲁木齐→伊宁火车票', owner: 'me', dueDate: dayOffset(-10), done: false },
      { id: 't5', title: '开售后买 10/3 伊宁→乌鲁木齐火车票', owner: 'me', dueDate: dayOffset(-10), done: false },
      { id: 't6', title: '确认 9/28 巩留取车、10/3 伊宁还车，核对异地还车费和救援范围', owner: 'me', dueDate: dayOffset(-7), done: false },
      { id: 't7', title: '预约那拉提门票／区间车', owner: 'partner', dueDate: dayOffset(-5), done: false },
      { id: 't8', title: '确认赛里木湖 10/2 自驾票预约规则', owner: 'me', dueDate: dayOffset(-5), done: false },
      { id: 't9', title: '下载离线地图，收藏则克台、种蜂场、唐布拉住宿三个点', owner: 'partner', dueDate: dayOffset(-3), done: false },
      { id: 't10', title: '验车：轮胎、备胎、玻璃水、刹车、救援电话', owner: 'me', dueDate: dayOffset(4), done: false },
      { id: 't11', title: '9/27 晚第一次核对那拉提／S316／唐布拉天气和管制', owner: 'me', dueDate: dayOffset(3), done: false },
      { id: 't12', title: '9/28 晚做 S316 Go／No-Go 最终决定', owner: 'me', dueDate: dayOffset(4), done: false },
      { id: 't13', title: '9/29 出发前再确认路况，最晚 14:00 离开那拉提', owner: 'me', dueDate: dayOffset(5), done: false }
    ],
    checklist: [
      { id: 'c1', name: '身份证', quantity: '2张', category: '证件', owner: 'me', packed: false, needBuy: false, note: '随身携带' },
      { id: 'c2', name: '机票／火车票行程单', quantity: '', category: '证件', owner: 'me', packed: false, needBuy: false, note: '截图存手机' },
      { id: 'c3', name: '冲锋衣（防风防雨）', quantity: '2件', category: '衣物', owner: 'me', packed: false, needBuy: false, note: '山区温差大' },
      { id: 'c4', name: '抓绒／羽绒内层', quantity: '2件', category: '衣物', owner: 'partner', packed: false, needBuy: false, note: '清晨夜间 0-10℃，同期出现过 -2℃' },
      { id: 'c5', name: '帽子 / 围巾 / 手套', quantity: '', category: '衣物', owner: 'partner', packed: false, needBuy: false, note: '唐布拉山谷风大' },
      { id: 'c6', name: '舒适的驾驶鞋', quantity: '2双', category: '衣物', owner: 'me', packed: false, needBuy: false, note: '' },
      { id: 'c7', name: '常用药品', quantity: '1包', category: '药品', owner: 'partner', packed: false, needBuy: false, note: '肠胃药、感冒药、创可贴' },
      { id: 'c8', name: '保温杯', quantity: '1个', category: '自驾', owner: 'me', packed: false, needBuy: false, note: '' },
      { id: 'c9', name: '车载手机支架', quantity: '1个', category: '自驾', owner: 'me', packed: false, needBuy: false, note: 'S316 全程要专心' },
      { id: 'c10', name: '车充 + 数据线', quantity: '', category: '自驾', owner: 'me', packed: false, needBuy: false, note: '' },
      { id: 'c11', name: '车用垃圾袋 / 湿巾 / 纸巾', quantity: '', category: '自驾', owner: 'partner', packed: false, needBuy: false, note: '' },
      { id: 'c12', name: '充电宝', quantity: '2个', category: '电子', owner: 'partner', packed: false, needBuy: false, note: '' },
      { id: 'c13', name: '暖宝宝', quantity: '1包', category: '其他', owner: 'partner', packed: false, needBuy: true, note: '' },
      { id: 'c14', name: '雨具', quantity: '2套', category: '其他', owner: 'me', packed: false, needBuy: false, note: '' },
      { id: 'c15', name: '饮用水和干粮', quantity: '', category: '其他', owner: 'me', packed: false, needBuy: true, note: '9/24 乌鲁木齐落地采购' }
    ],
    bookings: [
      { id: 'b1', type: 'flight', typeLabel: '往返机票', title: '广州 ⇄ 乌鲁木齐', subtitle: '去程 9/24 15:40–20:55 · 返程 10/5 14:45–20:00', date: dayOffset(0), endDate: dayOffset(11), status: 'booked', statusLabel: '已出票', note: '白云 T2 ⇄ 天山机场' },
      { id: 'b2', type: 'train', typeLabel: '火车', title: '乌鲁木齐 → 伊宁', subtitle: '9/25 白天班次 · 约 5–5.5 小时', date: dayOffset(1), endDate: '', status: 'pending', statusLabel: '待购票', note: '参考 C843／C845，开售后确认' },
      { id: 'b3', type: 'train', typeLabel: '火车', title: '伊宁 → 乌鲁木齐', subtitle: '10/3 午后班次 · 约 5 小时', date: dayOffset(9), endDate: '', status: 'pending', statusLabel: '待购票', note: '选中午以后出发的班次' },
      { id: 'b4', type: 'hotel', typeLabel: '住宿', title: '乌鲁木齐住宿（第一晚）', subtitle: '9/24 · 1 晚', date: dayOffset(0), endDate: dayOffset(0), status: 'pending', statusLabel: '待预订', note: '机场和火车站都方便的位置' },
      { id: 'b5', type: 'hotel', typeLabel: '住宿', title: '巩留住宿', subtitle: '9/25 – 9/27 · 3 晚', date: dayOffset(1), endDate: dayOffset(3), status: 'pending', statusLabel: '待预订', note: '住旅拍门店附近，三天不换酒店' },
      { id: 'b6', type: 'photo', typeLabel: '旅拍', title: '库尔德宁婚纱旅拍', subtitle: '9/26 全天 · 摄影团队用车', date: dayOffset(2), endDate: '', status: 'confirmed', statusLabel: '已确认', note: '9/25 试婚纱、对剧本' },
      { id: 'b7', type: 'hotel', typeLabel: '住宿', title: '那拉提住宿', subtitle: '9/28 · 1 晚', date: dayOffset(4), endDate: dayOffset(4), status: 'pending', statusLabel: '待预订', note: '首选智选假日，备选金陵山庄／英迪格' },
      { id: 'b8', type: 'car', typeLabel: '租车', title: '巩留取车 · 伊宁还车', subtitle: '9/28 11:00 取 · 10/3 还', date: dayOffset(4), endDate: dayOffset(9), status: 'pending', statusLabel: '待确认', note: '异地还车，核对保险和救援范围' },
      { id: 'b9', type: 'hotel', typeLabel: '住宿', title: '唐布拉／种蜂场住宿', subtitle: '9/29 · 1 晚', date: dayOffset(5), endDate: dayOffset(5), status: 'pending', statusLabel: '待预订', note: '首选黑蜂庄园，必须可免费取消' },
      { id: 'b10', type: 'hotel', typeLabel: '住宿', title: '伊宁住宿', subtitle: '9/30 – 10/2 · 3 晚连住', date: dayOffset(6), endDate: dayOffset(8), status: 'pending', statusLabel: '待预订', note: '首选万枫，备选四点喜来登／洲际' },
      { id: 'b11', type: 'hotel', typeLabel: '住宿', title: '乌鲁木齐住宿（回程）', subtitle: '10/3 – 10/4 · 2 晚', date: dayOffset(9), endDate: dayOffset(10), status: 'pending', statusLabel: '待预订', note: '地铁便利、去机场顺手' }
    ],
    itinerary: [
      { day: 1, date: dayOffset(0), city: '广州 → 乌鲁木齐', title: '落地，入住和采购', traffic: '航班 15:40–20:55 · 不自驾', stay: '乌鲁木齐', scenes: ['采购饮用水、干粮、暖宝宝'] },
      { day: 2, date: dayOffset(1), city: '乌鲁木齐 → 伊宁 → 巩留', title: '火车去伊宁，试婚纱', traffic: '火车约 5–5.5 小时 · 旅拍方接驳至巩留', stay: '巩留', scenes: ['试婚纱', '确认造型和拍摄剧本'] },
      { day: 3, date: dayOffset(2), city: '巩留 ⇄ 库尔德宁', title: '库尔德宁全天婚纱拍摄', traffic: '当地团队用车', stay: '巩留', scenes: ['库尔德宁'] },
      { day: 4, date: dayOffset(3), city: '巩留', title: '选片休整，第一次复核路况', traffic: '尽量不开车', stay: '巩留', scenes: ['选片', '核对 9/29 天气与 S316 管制'] },
      { day: 5, date: dayOffset(4), city: '巩留 → 那拉提', title: '取车去那拉提，坐区间车', traffic: '自驾约 3 小时 · 15:00 进景区，18:30 返回', stay: '那拉提镇', scenes: ['空中草原', '天界台', '游牧人家'] },
      { day: 6, date: dayOffset(5), city: '那拉提 → 唐布拉', title: '走 G218 → S316 进唐布拉', traffic: '经则克台 · S316 约 3–3.5 小时，14:00 前离开那拉提', stay: '唐布拉／种蜂场', scenes: ['S316 山路', '种蜂场', '唐布拉西段'] },
      { day: 7, date: dayOffset(6), city: '唐布拉 → 伊宁', title: '唐布拉西段，经尼勒克回伊宁', traffic: 'S315 → 尼勒克 → 伊宁 · 约 3–4 小时', stay: '伊宁', scenes: ['唐布拉河谷', '百里画廊', '尼勒克'] },
      { day: 8, date: dayOffset(7), city: '伊宁', title: '休整日，逛逛老城', traffic: '车停酒店 · 步行＋市内交通', stay: '伊宁', scenes: ['六星街', '喀赞其'] },
      { day: 9, date: dayOffset(8), city: '伊宁 ⇄ 赛里木湖', title: '赛里木湖一日往返', traffic: 'G30 往返 · 全天约 6–7 小时，16:30 前离开', stay: '伊宁', scenes: ['赛里木湖', '果子沟'] },
      { day: 10, date: dayOffset(9), city: '伊宁 → 乌鲁木齐', title: '还车，火车回乌鲁木齐', traffic: '动车约 5 小时 · 预留 2 小时还车', stay: '乌鲁木齐', scenes: ['还车验车'] },
      { day: 11, date: dayOffset(10), city: '乌鲁木齐', title: '城市游玩（也是缓冲日）', traffic: '市内交通', stay: '乌鲁木齐', scenes: ['2–3 个同方向景点'] },
      { day: 12, date: dayOffset(11), city: '乌鲁木齐 → 广州', title: '返程回家', traffic: '11:00 前往机场 · 航班 14:45–20:00', stay: '——', scenes: [] }
    ],
    forms: [
      {
        id: 'f1',
        title: '旅拍问卷（我的）',
        owner: 'me',
        updatedAt: formatDate(addDays(new Date(), -2)),
        questions: [
          { id: 'q1', label: '身高和上衣尺码', type: 'text', answer: '' },
          { id: 'q2', label: '妆造需求', type: 'choice', options: ['全妆', '淡妆', '不用'], answer: '' },
          { id: 'q3', label: '禁忌和特别要求', type: 'text', answer: '' }
        ]
      },
      {
        id: 'f2',
        title: '旅拍问卷（她的）',
        owner: 'partner',
        updatedAt: formatDate(addDays(new Date(), -1)),
        questions: [
          { id: 'q1', label: '身高和上衣尺码', type: 'text', answer: '' },
          { id: 'q2', label: '妆造需求', type: 'choice', options: ['全妆', '淡妆', '不用'], answer: '' },
          { id: 'q3', label: '禁忌和特别要求', type: 'text', answer: '' }
        ]
      }
    ],
    budget: {
      total: 0,
      entries: []
    }
  };
}

function buildWishes() {
  const daysAgo = days => formatDate(addDays(new Date(), -days));
  return [
    { id: 'w1', title: '去新疆看秋天', category: '旅行', cover: '/assets/wishes/mountain.png', note: '看一次喀纳斯的金色。', wantedBy: ['me', 'partner'], date: '', done: false, convertedPlanId: 'plan-xinjiang', createdAt: daysAgo(12) },
    { id: 'w2', title: '一起学做陶艺', category: '活动', cover: '/assets/wishes/pottery.png', note: '最好能各做一只杯子。', wantedBy: ['me', 'partner'], date: '', done: false, convertedPlanId: '', createdAt: daysAgo(6) },
    { id: 'w3', title: '看一次日出', category: '生活', cover: '/assets/wishes/sunrise.png', note: '选一个不用上班的早晨。', wantedBy: ['me', 'partner'], date: '', done: false, convertedPlanId: '', createdAt: daysAgo(4) },
    { id: 'w4', title: '养一只小狗', category: '生活', cover: '/assets/wishes/puppy.png', note: '金毛或者柴犬都好。', wantedBy: ['me', 'partner'], date: '', done: false, convertedPlanId: '', createdAt: daysAgo(3) },
    { id: 'w5', title: '冬天去北欧看极光', category: '旅行', cover: '/assets/wishes/aurora.png', note: '攒假期的动力。', wantedBy: ['me'], date: '', done: false, convertedPlanId: '', createdAt: daysAgo(2) }
  ];
}

function buildActivities() {
  const minutesAgo = minutes => new Date(Date.now() - minutes * 60000).toISOString();
  return [
    { id: 'act-1', actor: 'partner', kind: 'form', text: '她更新了旅拍问卷', at: minutesAgo(3) },
    { id: 'act-2', actor: 'me', kind: 'checklist', text: '我把「冲锋衣」打包完成', at: minutesAgo(95) },
    { id: 'act-3', actor: 'partner', kind: 'wish', text: '她新增了愿望「一起学做陶艺」', at: minutesAgo(60 * 20) },
    { id: 'act-4', actor: 'me', kind: 'booking', text: '我确认了库尔德宁旅拍的档期', at: minutesAgo(60 * 26) }
  ];
}

module.exports = { buildXinjiangPlan, buildWishes, buildActivities };
