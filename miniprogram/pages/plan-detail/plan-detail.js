const { loadState } = require('../../services/store');
const plansService = require('../../services/plans');
const editing = require('../../services/plan-editing');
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
    bookingTitle: '',
    bookingDate: '',
    bookingAmount: '',
    todoTitle: '',
    todoOwner: 'me',
    todoDueDate: '',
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
    if (!plan) {
      this.setData({ plan: null, activeSheet: '' });
      return;
    }
    const progress = plansService.progressOf(plan);
    const modules = [
      { key: 'itinerary', label: '行程', value: plan.itinerary && plan.itinerary.length ? `${plan.itinerary.length} 天` : '还没有' },
      { key: 'checklist', label: '物资', value: (plan.checklist || []).length ? `${(plan.checklist || []).filter(item => item.packed).length}/${plan.checklist.length} 项` : '—' },
      { key: 'bookings', label: '预订', value: (plan.bookings || []).length ? `${plan.bookings.length} 笔` : '—' },
      { key: 'todos', label: '待办', value: (plan.todos || []).length ? `${(plan.todos || []).filter(item => item.done).length}/${plan.todos.length} 项` : '—' },
      { key: 'forms', label: '问卷', value: (plan.forms || []).length ? `${(plan.forms || []).filter(form => form.questions.length && form.questions.every(question => !!question.answer)).length}/${plan.forms.length} 份` : '—' },
      { key: 'budget', label: '预算', value: plan.budget && plan.budget.total ? `¥${plan.budget.total.toLocaleString()}` : '—' }
    ];
    const grouped = this.groupChecklist(plan);
    const dayStrip = (plan.itinerary || []).map((day, index) => ({ index, day: day.day, date: day.date, city: day.city, dateText: day.date ? day.date.slice(5).replace('-', '/') : '' }));
    const dayIndex = Math.min(this.data.dayIndex, Math.max(0, dayStrip.length - 1));
    this.setData({
      dayIndex,
      segment: dayStrip.length ? this.data.segment : 'overview',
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
      activeDay: dayStrip[dayIndex] || null,
      dayBookings: this.bookingsForDay(plan, dayStrip, dayIndex),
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
    return (plan.bookings || []).filter(booking => booking.date && booking.date <= day.date && (booking.endDate || booking.date) >= day.date);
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
    getApp().setTabBarHidden(true);
    this.setData({ activeSheet: key });
  },
  closeSheet() {
    getApp().setTabBarHidden(false);
    this.setData({ activeSheet: '' });
    this.refresh();
  },
  noop() {},
  editEntry(event) {
    const { kind, id = '', form = '' } = event.currentTarget.dataset;
    wx.navigateTo({ url: `/pages/plan-edit/plan-edit?plan=${encodeURIComponent(this.planId)}&kind=${kind}&id=${encodeURIComponent(id)}&form=${encodeURIComponent(form)}` });
  },
  removeEntry(event) {
    const { kind, id, form = '' } = event.currentTarget.dataset;
    wx.showModal({
      title: '删除这条内容？', content: kind === 'forms' ? '问卷及其答案会一并删除。' : '删除后无法恢复。', confirmText: '删除', confirmColor: '#D85D3F',
      success: ({ confirm }) => {
        if (!confirm) return;
        editing.removeEntry(this.planId, kind, id, form);
        this.refresh();
      }
    });
  },
  removePlan() {
    wx.showModal({
      title: '删除这个计划？', content: '计划中的行程、待办、预订、物资、预算和问卷都会删除，关联愿望保留。', confirmText: '删除', confirmColor: '#D85D3F',
      success: ({ confirm }) => {
        if (!confirm) return;
        editing.removePlan(this.planId);
        this.goBack();
      }
    });
  },
  goBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/plans/plans' }) }); },
  toggleTodo(event) {
    plansService.toggleTodo(this.planId, event.currentTarget.dataset.id);
    plansService.recordActivity('todo', `我把「${event.currentTarget.dataset.title}」打勾了`);
    this.refresh();
  },
  todoTitleInput(event) { this.setData({ todoTitle: event.detail.value }); },
  setTodoOwner(event) { this.setData({ todoOwner: event.currentTarget.dataset.owner }); },
  onTodoDueDate(event) { this.setData({ todoDueDate: event.detail.value }); },
  addTodo() {
    const { todoTitle, todoOwner, todoDueDate } = this.data;
    if (!todoTitle.trim()) {
      wx.showToast({ title: '先写待办内容', icon: 'none' });
      return;
    }
    try {
      plansService.addTodo(this.planId, { title: todoTitle, owner: todoOwner, dueDate: todoDueDate });
    } catch (error) {
      wx.showToast({ title: error.message || '添加失败', icon: 'none' });
      return;
    }
    plansService.recordActivity('todo', `我新增了待办「${todoTitle.trim()}」`);
    this.setData({ todoTitle: '', todoDueDate: '' });
    this.refresh();
  },
  removeTodo(event) {
    const id = event.currentTarget.dataset.id;
    const todo = (this.data.plan.todos || []).find(item => item.id === id);
    wx.showModal({
      title: '删除这条待办？',
      content: `「${todo ? todo.title : ''}」会从列表里移除。`,
      confirmText: '删除',
      confirmColor: '#D85D3F',
      success: ({ confirm }) => {
        if (!confirm) return;
        plansService.removeTodo(this.planId, id);
        this.refresh();
      }
    });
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
  removeChecklistItem(event) {
    const id = event.currentTarget.dataset.id;
    const item = (this.data.plan.checklist || []).find(entry => entry.id === id);
    wx.showModal({
      title: '移出这件物资？',
      content: `「${item ? item.name : ''}」会从清单里移除。`,
      confirmText: '移出',
      confirmColor: '#D85D3F',
      success: ({ confirm }) => {
        if (!confirm) return;
        plansService.removeChecklistItem(this.planId, id);
        this.refresh();
      }
    });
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
  bookingTitleInput(event) { this.setData({ bookingTitle: event.detail.value }); },
  bookingAmountInput(event) { this.setData({ bookingAmount: event.detail.value }); },
  onBookingDate(event) { this.setData({ bookingDate: event.detail.value }); },
  addBooking() {
    const { bookingTitle, bookingDate, bookingAmount } = this.data;
    if (!bookingTitle.trim()) {
      wx.showToast({ title: '先写预订名称', icon: 'none' });
      return;
    }
    try {
      plansService.addBooking(this.planId, { title: bookingTitle, date: bookingDate, amount: bookingAmount });
    } catch (error) {
      wx.showToast({ title: error.message || '添加失败', icon: 'none' });
      return;
    }
    plansService.recordActivity('booking', `我新增了预订「${bookingTitle.trim()}」`);
    this.setData({ bookingTitle: '', bookingDate: '', bookingAmount: '' });
    this.refresh();
  },
  removeBooking(event) {
    const id = event.currentTarget.dataset.id;
    const booking = (this.data.plan.bookings || []).find(item => item.id === id);
    wx.showModal({
      title: '删除这笔预订？',
      content: `「${booking ? booking.title : ''}」会从列表里移除。`,
      confirmText: '删除',
      confirmColor: '#D85D3F',
      success: ({ confirm }) => {
        if (!confirm) return;
        plansService.removeBooking(this.planId, id);
        plansService.recordActivity('booking', `我删掉了预订「${booking ? booking.title : ''}」`);
        this.refresh();
      }
    });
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
    if (!Number.isFinite(Number(this.data.budgetAmount)) || Number(this.data.budgetAmount) <= 0) {
      wx.showToast({ title: '金额需要大于零', icon: 'none' });
      return;
    }
    plansService.addBudgetEntry(this.planId, this.data.budgetName, this.data.budgetAmount);
    this.setData({ budgetName: '', budgetAmount: '' });
    this.refresh();
  },
  removeBudgetEntry(event) {
    const id = event.currentTarget.dataset.id;
    const entry = (this.data.plan.budget.entries || []).find(item => item.id === id);
    wx.showModal({
      title: '删除这笔预算？',
      content: `「${entry ? entry.name : ''} · ¥${entry ? entry.amount : ''}」会从预算里移除。`,
      confirmText: '删除',
      confirmColor: '#D85D3F',
      success: ({ confirm }) => {
        if (!confirm) return;
        plansService.removeBudgetEntry(this.planId, id);
        this.refresh();
      }
    });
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
