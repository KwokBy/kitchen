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
    todos: [
      { id: 't1', title: '预订民宿', owner: 'me', dueDate: day(-7), done: false },
      { id: 't2', title: '出发前检查轮胎和油量', owner: 'partner', dueDate: day(-1), done: true }
    ],
    checklist: [
      { id: 'c1', name: '身份证', quantity: '2张', category: '证件', owner: 'me', packed: false, needBuy: false, note: '' },
      { id: 'c2', name: '防晒霜', quantity: '1支', category: '其他', owner: 'partner', packed: true, needBuy: false, note: '' }
    ],
    bookings: [
      { id: 'b1', type: 'hotel', typeLabel: '住宿', title: '海边民宿', subtitle: '2 晚 · 可免费取消', date: day(0), endDate: day(1), status: 'confirmed', statusLabel: '已确认', note: '' },
      { id: 'b2', type: 'other', typeLabel: '门票', title: '景区门票', subtitle: '2 张', date: day(1), endDate: '', status: 'pending', statusLabel: '待支付', note: '' }
    ],
    itinerary: [
      { day: 1, date: day(0), city: '广州 → 海边小镇', title: '出发，入住', traffic: '自驾约 3 小时', stay: '海边民宿', scenes: ['看日落'] },
      { day: 2, date: day(1), city: '海边小镇', title: '看海，吃海鲜', traffic: '步行', stay: '海边民宿', scenes: ['海滩', '渔港'] },
      { day: 3, date: day(2), city: '海边小镇 → 广州', title: '返程', traffic: '自驾约 3 小时', stay: '——', scenes: [] }
    ],
    forms: [
      {
        id: 'f1',
        title: '出行偏好（我的）',
        owner: 'me',
        updatedAt: day(-2),
        questions: [
          { id: 'q1', label: '想吃什么', type: 'text', answer: '' },
          { id: 'q2', label: '出发时间', type: 'choice', options: ['早上', '下午'], answer: '' }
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
    { id: 'w1', title: '去看一次海', category: '旅行', cover: '/assets/wishes/mountain.png', note: '挑一个不用上班的周末。', wantedBy: ['me', 'partner'], date: '', done: false, convertedPlanId: 'plan-sample', createdAt: daysAgo(12) },
    { id: 'w2', title: '一起学做陶艺', category: '活动', cover: '/assets/wishes/pottery.png', note: '最好能各做一只杯子。', wantedBy: ['me', 'partner'], date: '', done: false, convertedPlanId: '', createdAt: daysAgo(6) },
    { id: 'w3', title: '看一次日出', category: '生活', cover: '/assets/wishes/sunrise.png', note: '选一个不用上班的早晨。', wantedBy: ['me'], date: '', done: false, convertedPlanId: '', createdAt: daysAgo(4) }
  ];
}

function buildActivities() {
  const minutesAgo = minutes => new Date(Date.now() - minutes * 60000).toISOString();
  return [
    { id: 'act-1', actor: 'partner', kind: 'form', text: '她更新了出行偏好', at: minutesAgo(3) },
    { id: 'act-2', actor: 'me', kind: 'checklist', text: '我把「身份证」打包完成', at: minutesAgo(95) },
    { id: 'act-3', actor: 'partner', kind: 'wish', text: '她新增了愿望「一起学做陶艺」', at: minutesAgo(60 * 20) }
  ];
}

module.exports = { buildSamplePlan, buildWishes, buildActivities };
