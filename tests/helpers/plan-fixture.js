const { formatDate, addDays } = require('../../miniprogram/utils/date');

// 测试用样例数据：固定在过去的日子，保证倒计时等断言稳定
const TRIP_START = new Date(2026, 9, 16);
const day = offset => formatDate(addDays(TRIP_START, offset));

function buildSamplePlan() {
  return {
    id: 'plan-sample',
    type: 'travel',
    typeLabel: '旅行',
    title: '周末海边自驾',
    note: '不赶路，慢慢开。',
    cover: '/assets/covers/generic.png',
    startDate: day(0),
    endDate: day(2),
    status: 'active',
    statusLabel: '进行中',
    blocks: [
      { id: 'blk-itinerary', kind: 'itinerary', title: '行程', days: [
        { id: 'day-1', day: 1, date: day(0), city: '广州 → 海边小镇', title: '出发，入住', traffic: '自驾约 3 小时', stay: '海边民宿', scenes: ['看日落'] },
        { id: 'day-2', day: 2, date: day(1), city: '海边小镇', title: '看海，吃海鲜', traffic: '步行', stay: '海边民宿', scenes: ['海滩', '渔港'] },
        { id: 'day-3', day: 3, date: day(2), city: '海边小镇 → 广州', title: '返程', traffic: '自驾约 3 小时', stay: '——', scenes: [] }
      ] },
      { id: 'blk-bookings', kind: 'bookings', title: '预订', items: [
        { id: 'b1', typeLabel: '住宿', title: '海边民宿', subtitle: '2 晚 · 可免费取消', date: day(0), endDate: day(1), status: 'confirmed', statusLabel: '已确认', amount: 0, note: '' },
        { id: 'b2', typeLabel: '门票', title: '景区门票', subtitle: '2 张', date: day(1), endDate: '', status: 'pending', statusLabel: '待支付', amount: 0, note: '' }
      ] },
      { id: 'blk-todos', kind: 'list', title: '待办', items: [
        { id: 't1', title: '预订民宿', owner: 'me', dueDate: day(-7), done: false, note: '' },
        { id: 't2', title: '出发前检查轮胎和油量', owner: 'partner', dueDate: day(-1), done: true, note: '' }
      ] },
      { id: 'blk-packing', kind: 'list', title: '物资', items: [
        { id: 'c1', title: '身份证 · 2张', owner: 'me', dueDate: '', done: false, note: '随身携带' },
        { id: 'c2', title: '防晒霜 · 1支', owner: 'partner', dueDate: '', done: true, note: '' }
      ] },
      { id: 'blk-notes', kind: 'notes', title: '想吃的店', body: '渔港那家烧烤' },
      { id: 'blk-form', kind: 'form', title: '出行偏好（我的）', owner: 'me', updatedAt: day(-2), questions: [
        { id: 'q1', label: '想吃什么', type: 'text', answer: '' },
        { id: 'q2', label: '出发时间', type: 'choice', options: ['早上', '下午'], answer: '' }
      ] },
      { id: 'blk-budget', kind: 'budget', title: '预算', entries: [] }
    ]
  };
}

function buildWishes() {
  const daysAgo = days => formatDate(addDays(new Date(), -days));
  return [
    { id: 'w1', title: '去看一次海', category: '旅行', cover: '/assets/wishes/mountain.png', note: '挑一个不用上班的周末。', wantedBy: ['me', 'partner'], date: '', done: false, convertedPlanId: 'plan-sample', createdAt: daysAgo(12) },
    { id: 'w2', title: '一起学做陶艺', category: '活动', cover: '/assets/wishes/pottery.png', note: '最好能各做一只杯子。', wantedBy: ['me', 'partner'], date: '', done: false, convertedPlanId: '', createdAt: daysAgo(6) },
    { id: 'w3', title: '看一次日出', category: '生活', cover: '/assets/wishes/sunrise.png', note: '选一个不用上班的早晨。', wantedBy: ['me'], date: '', done: false, convertedPlanId: '', createdAt: daysAgo(4) }
  ];
}

function buildActivities() {
  const minutesAgo = minutes => new Date(Date.now() - minutes * 60000).toISOString();
  return [
    { id: 'act-1', actor: 'partner', kind: 'form', text: '她更新了出行偏好', at: minutesAgo(3) },
    { id: 'act-2', actor: 'me', kind: 'plan', text: '我把「身份证」打勾了', at: minutesAgo(95) },
    { id: 'act-3', actor: 'partner', kind: 'wish', text: '她新增了愿望「一起学做陶艺」', at: minutesAgo(60 * 20) }
  ];
}

module.exports = { buildSamplePlan, buildWishes, buildActivities };
