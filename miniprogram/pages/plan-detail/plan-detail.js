const { loadState } = require('../../services/store');
const plansService = require('../../services/plans');
const notificationsService = require('../../services/notifications');

function ownerName(state, owner) {
  return owner === 'partner' ? '她' : '我';
}

Page({
  data: {
    plan: null,
    progress: null,
    modules: [],
    segment: 'overview',
    hasItinerary: false,
    activeSheet: '',
    sheetPlan: null,
    groupedChecklist: [],
    dayIndex: 0,
    dayStrip: [],
    activeDay: null,
    dayBookings: [],
    dayChecklist: [],
    checklistFilter: 'all',
    newItemName: '',
    newItemOwner: 'me',
    newItemCategory: '其他',
    budgetName: '',
    budgetAmount: '',
    ownerLabels: { me: '我', partner: '她' }
  },
  onLoad(options) {
    this.planId = options.id || '';
  },
  onShow() {
    const plan = plansService.getPlan(this.planId);
    if (!plan) {
      wx.showToast({ title: '计划不存在', icon: 'none' });
      setTimeout(() => wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/plans/plans' }) }), 600);
      return;
    }
    wx.setNavigationBarTitle({ title: plan.title });
    this.refresh();
  },
  refresh() {
    const plan = plansService.getPlan(this.planId);
    if (!plan) return;
    const progress = plansService.progressOf(plan);
    const modules = [
      { key: 'itinerary', label: '行程', value: plan.itinerary && plan.itinerary.length ? `${plan.itinerary.length} 天` : '还没有' },
      { key: 'checklist', label: '物资', value: (plan.checklist || []).length ? `${(plan.checklist || []).filter(item => item.packed).length}/${plan.checklist.length} 项` : '—' },
      { key: 'bookings', label: '预订', value: (plan.bookings || []).length ? `${plan.bookings.length} 笔` : '—' },
      { key: 'todos', label: '待办', value: (plan.todos || []).length ? `${(plan.todos || []).filter(item => item.done).length}/${plan.todos.length} 项` : '—' },
      { key: 'forms', label: plan.type === 'travel' ? '旅拍问卷' : '问卷', value: (plan.forms || []).length ? `${(plan.forms || []).filter(form => form.questions.every(question => !!question.answer)).length}/${plan.forms.length} 份` : '—' },
      { key: 'budget', label: '预算', value: plan.budget && plan.budget.total ? `¥${plan.budget.total.toLocaleString()}` : '—' }
    ];
    const grouped = this.groupChecklist(plan);
    const dayStrip = (plan.itinerary || []).map((day, index) => ({ index, day: day.day, date: day.date, city: day.city, dateText: day.date ? day.date.slice(5).replace('-', '/') : '' }));
    this.setData({
      plan: {
        ...plan,
        dateText: plansService.dateRangeText(plan),
        countdown: plansService.countdownText(plan),
        paidTotal: (plan.budget.entries || []).filter(entry => entry.paid).reduce((sum, entry) => sum + entry.amount, 0)
      },
      progress,
      modules,
      hasItinerary: !!(plan.itinerary && plan.itinerary.length),
      groupedChecklist: grouped,
      dayStrip,
      activeDay: dayStrip[this.data.dayIndex] || dayStrip[0] || null,
      dayBookings: this.bookingsForDay(plan, dayStrip, this.data.dayIndex),
      dayChecklist: this.checklistForFilter(this.data.checklistFilter)
    });
  },
  groupChecklist(plan) {
    const map = {};
    (plan.checklist || []).forEach(item => {
      const category = item.category || '其他';
      if (!map[category]) map[category] = [];
      map[category].push({ ...item, ownerLabel: ownerName(loadState(), item.owner) });
    });
    return Object.keys(map).map(category => ({ category, items: map[category] }));
  },
  bookingsForDay(plan, dayStrip, dayIndex) {
    const day = dayStrip[dayIndex];
    if (!day) return [];
    return (plan.bookings || []).filter(booking => booking.date === day.date);
  },
  checklistForFilter(filter) {
    const plan = plansService.getPlan(this.planId);
    if (!plan) return [];
    const all = (plan.checklist || []).map(item => ({ ...item, ownerLabel: ownerName(loadState(), item.owner) }));
    if (filter === 'all') return all;
    return all.filter(item => item.owner === filter);
  },
  setSegment(event) {
    this.setData({ segment: event.currentTarget.dataset.segment });
    if (event.currentTarget.dataset.segment === 'execute') this.prepareExecute();
  },
  prepareExecute() {
    const plan = this.data.plan;
    if (!plan || !this.data.dayStrip.length) return;
    this.setData({ dayIndex: 0 });
    this.selectDayByIndex(0);
  },
  selectDay(event) {
    this.selectDayByIndex(Number(event.currentTarget.dataset.index));
  },
  selectDayByIndex(index) {
    const day = this.data.dayStrip[index];
    if (!day) return;
    this.setData({ dayIndex: index, activeDay: day, dayBookings: this.bookingsForDay(this.data.plan, this.data.dayStrip, index) });
  },
  setChecklistFilter(event) {
    const filter = event.currentTarget.dataset.filter;
    this.setData({ checklistFilter: filter, dayChecklist: this.checklistForFilter(filter) });
  },
  openSheet(event) {
    const key = event.currentTarget.dataset.key;
    if (key === 'itinerary' && !this.data.hasItinerary) {
      wx.showToast({ title: '还没有安排行程', icon: 'none' });
      return;
    }
    if (key === 'bookings' && !(this.data.plan.bookings || []).length) {
      wx.showToast({ title: '还没有预订记录', icon: 'none' });
      return;
    }
    if (key === 'todos' && !(this.data.plan.todos || []).length) {
      wx.showToast({ title: '这个计划还没有待办', icon: 'none' });
      return;
    }
    if (key === 'forms' && !(this.data.plan.forms || []).length) {
      wx.showToast({ title: '还没有问卷', icon: 'none' });
      return;
    }
    getApp().setTabBarHidden(true);
    this.setData({ activeSheet: key });
  },
  closeSheet() {
    getApp().setTabBarHidden(false);
    this.setData({ activeSheet: '' });
    this.refresh();
  },
  noop() {},
  goBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/plans/plans' }) }); },
  toggleTodo(event) {
    plansService.toggleTodo(this.planId, event.currentTarget.dataset.id);
    plansService.recordActivity('todo', `我把「${event.currentTarget.dataset.title}」打勾了`);
    this.refresh();
  },
  togglePacked(event) {
    plansService.toggleChecklistItem(this.planId, event.currentTarget.dataset.id);
    plansService.recordActivity('checklist', `我把「${event.currentTarget.dataset.name}」准备完成`);
    this.refresh();
  },
  newItemInput(event) { this.setData({ newItemName: event.detail.value }); },
  setNewItemOwner(event) { this.setData({ newItemOwner: event.currentTarget.dataset.owner }); },
  addChecklistItem() {
    if (!this.data.newItemName.trim()) {
      wx.showToast({ title: '先写物资名字', icon: 'none' });
      return;
    }
    plansService.addChecklistItem(this.planId, { name: this.data.newItemName, category: this.data.newItemCategory, owner: this.data.newItemOwner });
    plansService.recordActivity('checklist', `我往物资清单加了「${this.data.newItemName.trim()}」`);
    this.setData({ newItemName: '' });
    this.refresh();
  },
  toggleBooking(event) {
    const booking = (this.data.plan.bookings || []).find(item => item.id === event.currentTarget.dataset.id);
    plansService.toggleBookingStatus(this.planId, event.currentTarget.dataset.id);
    if (booking) {
      const nowConfirmed = booking.status === 'pending';
      plansService.recordActivity('booking', `${nowConfirmed ? '我确认了' : '我打回了'}「${booking.title}」的订单`);
    }
    this.refresh();
  },
  saveAnswer(event) {
    const { form, question } = event.currentTarget.dataset;
    plansService.saveFormAnswer(this.planId, form, question, event.detail.value);
  },
  chooseAnswer(event) {
    const { form, question, option } = event.currentTarget.dataset;
    plansService.saveFormAnswer(this.planId, form, question, option);
    plansService.recordActivity('form', '我更新了旅拍问卷');
    this.refresh();
  },
  budgetNameInput(event) { this.setData({ budgetName: event.detail.value }); },
  budgetAmountInput(event) { this.setData({ budgetAmount: event.detail.value }); },
  toggleBudget(event) {
    plansService.toggleBudgetEntry(this.planId, event.currentTarget.dataset.id);
    this.refresh();
  },
  addBudget() {
    if (!this.data.budgetName.trim() || !this.data.budgetAmount) {
      wx.showToast({ title: '填好名目和金额', icon: 'none' });
      return;
    }
    plansService.addBudgetEntry(this.planId, this.data.budgetName, this.data.budgetAmount);
    this.setData({ budgetName: '', budgetAmount: '' });
    this.refresh();
  },
  togglePlanStatus() {
    plansService.markPlanDone(this.planId);
    const plan = plansService.getPlan(this.planId);
    if (plan && plan.status === 'done') plansService.recordActivity('plan', `「${plan.title}」完成啦`);
    this.refresh();
    wx.showToast({ title: plan && plan.status === 'done' ? '已标记完成' : '重新打开计划', icon: 'none' });
  },
  async remindPartner() {
    const remaining = this.data.progress.remaining;
    const plan = this.data.plan;
    try {
      const result = await notificationsService.planReminder(`${plan.title}还有${remaining}项待准备`);
      if (result && result.pushSent) {
        wx.showToast({ title: '微信提醒已发送', icon: 'success' });
      } else if (result) {
        wx.showToast({ title: '已发到厨房消息', icon: 'success' });
      } else {
        wx.showToast({ title: '已记下提醒，绑定厨房后可推送', icon: 'none' });
      }
    } catch (error) {
      wx.showToast({ title: error.message || '提醒发送失败', icon: 'none' });
    }
    plansService.recordActivity('plan', `我提醒了搭档：${plan.title}还有${remaining}项待准备`);
    this.refresh();
  }
});
