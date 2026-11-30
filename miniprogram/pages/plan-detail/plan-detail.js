const plansService = require('../../services/plans');
const editing = require('../../services/plan-editing');
const notificationsService = require('../../services/notifications');
const { BLOCK_KINDS, KIND_LABELS, budgetTotal } = require('../../data/plan-blocks');
const { followLive } = require('../../services/live');

const KIND_ICONS = { notes: '📝', list: '☑️', itinerary: '🗓️', bookings: '🎫', budget: '💰', form: '❓' };
const ownerLabel = owner => (owner === 'partner' ? '她' : '我');
const dateText = date => (date ? date.slice(5).replace('-', '/') : '');
const firstLine = (text, max = 40) => {
  const line = String(text || '').trim().split('\n')[0];
  return line.length > max ? `${line.slice(0, max)}…` : line;
};

function blockView(block, index, total) {
  const view = { id: block.id, kind: block.kind, kindLabel: KIND_LABELS[block.kind], icon: KIND_ICONS[block.kind], title: block.title, first: index === 0, last: index === total - 1 };
  switch (block.kind) {
    case 'notes':
      return { ...view, body: block.body || '', summary: firstLine(block.body) || '空' };
    case 'list': {
      const items = block.items || [];
      return { ...view, summary: `${items.filter(item => item.done).length}/${items.length}`, items: items.map(item => ({ ...item, meta: [ownerLabel(item.owner) === '她' ? '她来' : '', item.dueDate || '', item.note || ''].filter(Boolean).join(' · ') })) };
    }
    case 'itinerary':
      return { ...view, summary: `${(block.days || []).length} 天`, days: (block.days || []).map(day => ({ ...day, dateText: dateText(day.date) })) };
    case 'bookings': {
      const items = block.items || [];
      return { ...view, summary: `${items.length} 笔`, items: items.map(item => ({ ...item, dateText: item.date ? dateText(item.date) : '' })) };
    }
    case 'budget': {
      const entries = block.entries || [];
      const paid = entries.filter(entry => entry.paid).reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
      return { ...view, summary: `共 ¥${budgetTotal(block)} · 已付 ¥${Math.round(paid * 100) / 100}`, entries };
    }
    case 'form': {
      const questions = block.questions || [];
      return { ...view, summary: `${questions.filter(question => !!question.answer).length}/${questions.length} 已答`, questions, updatedAt: block.updatedAt || '' };
    }
    default:
      return view;
  }
}

Page({
  onHide() { if (this.unfollowLive) this.unfollowLive(); },
  onUnload() { if (this.unfollowLive) this.unfollowLive(); },
  data: {
    plan: null,
    progress: null,
    blocks: [],
    itemTitle: '',
    itemOwner: 'me',
    bookingTitle: '',
    bookingDate: '',
    bookingAmount: '',
    budgetName: '',
    budgetAmount: '',
    kindChoices: BLOCK_KINDS
  },
  onLoad(options) {
    this.planId = options.id || '';
  },
  onShow() {
    followLive(this, () => this.refresh());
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
      this.setData({ plan: null });
      return;
    }
    const progress = plansService.progressOf(plan);
    this.setData({
      plan: { ...plan, dateText: plansService.dateRangeText(plan), countdown: plansService.countdownText(plan) },
      progress,
      blocks: (plan.blocks || []).map((block, index, all) => blockView(block, index, all.length))
    });
  },

  // ---------- 板块 ----------
  openAddBlock() {
    wx.showActionSheet({
      itemList: BLOCK_KINDS.map(kind => `${KIND_ICONS[kind.value]} ${kind.label} · ${kind.hint}`),
      success: ({ tapIndex }) => {
        const kind = BLOCK_KINDS[tapIndex].value;
        const block = plansService.addBlock(this.planId, kind);
        if (kind === 'notes') this.openEditor('notes', block.id, block.id);
        this.refresh();
      }
    });
  },
  blockMenu(event) {
    const blockId = event.currentTarget.dataset.id;
    wx.showActionSheet({
      itemList: ['重命名', '上移', '下移', '删除板块'],
      success: ({ tapIndex }) => {
        if (tapIndex === 0) this.openEditor('block', blockId, blockId);
        if (tapIndex === 1) plansService.moveBlock(this.planId, blockId, -1);
        if (tapIndex === 2) plansService.moveBlock(this.planId, blockId, 1);
        if (tapIndex === 3) this.removeBlock(blockId);
        if (tapIndex !== 0 && tapIndex !== 3) this.refresh();
      }
    });
  },
  editBlock(event) { this.openEditor('block', event.currentTarget.dataset.id, event.currentTarget.dataset.id); },
  removeBlock(blockId) {
    const block = this.data.blocks.find(item => item.id === blockId);
    wx.showModal({
      title: `删除「${block ? block.title : ''}」？`, content: '板块里的内容会一起删除，无法恢复。', confirmText: '删除', confirmColor: '#D85D3F',
      success: ({ confirm }) => {
        if (!confirm) return;
        editing.removeEntry(this.planId, 'block', blockId);
        this.refresh();
      }
    });
  },
  editNotes(event) { this.openEditor('notes', event.currentTarget.dataset.id, event.currentTarget.dataset.id); },
  openEditor(kind, id, blockId) {
    wx.navigateTo({ url: `/pages/plan-edit/plan-edit?plan=${encodeURIComponent(this.planId)}&kind=${kind}&id=${encodeURIComponent(id || '')}&block=${encodeURIComponent(blockId || '')}` });
  },
  editEntry(event) {
    const { kind, id = '', block = '' } = event.currentTarget.dataset;
    this.openEditor(kind, id, block);
  },
  removeEntry(event) {
    const { kind, id, block = '' } = event.currentTarget.dataset;
    wx.showModal({
      title: '删除这条内容？', content: '删除后无法恢复。', confirmText: '删除', confirmColor: '#D85D3F',
      success: ({ confirm }) => {
        if (!confirm) return;
        editing.removeEntry(this.planId, kind, id, block);
        this.refresh();
      }
    });
  },

  // ---------- 清单 ----------
  itemTitleInput(event) { this.setData({ itemTitle: event.detail.value }); },
  setItemOwner(event) { this.setData({ itemOwner: event.currentTarget.dataset.owner }); },
  toggleItem(event) {
    const { block, id, title } = event.currentTarget.dataset;
    plansService.toggleListItem(this.planId, block, id);
    plansService.recordActivity('todo', `我把「${title}」打勾了`);
    this.refresh();
  },
  addItem(event) {
    const blockId = event.currentTarget.dataset.block;
    if (!this.data.itemTitle.trim()) {
      wx.showToast({ title: '先写内容', icon: 'none' });
      return;
    }
    plansService.addListItem(this.planId, blockId, { title: this.data.itemTitle, owner: this.data.itemOwner });
    this.setData({ itemTitle: '' });
    this.refresh();
  },

  // ---------- 行程 ----------
  // 行程条目走通用 editEntry / removeEntry。

  // ---------- 预订 ----------
  toggleBooking(event) {
    const { block, id } = event.currentTarget.dataset;
    const plan = plansService.getPlan(this.planId);
    const booking = ((plan.blocks || []).find(item => item.id === block) || { items: [] }).items.find(item => item.id === id);
    plansService.toggleBookingStatus(this.planId, block, id);
    if (booking) plansService.recordActivity('booking', `我${booking.status === 'pending' ? '确认了' : '打回了'}「${booking.title}」的订单`);
    this.refresh();
  },
  bookingTitleInput(event) { this.setData({ bookingTitle: event.detail.value }); },
  bookingAmountInput(event) { this.setData({ bookingAmount: event.detail.value }); },
  onBookingDate(event) { this.setData({ bookingDate: event.detail.value }); },
  addBooking(event) {
    const blockId = event.currentTarget.dataset.block;
    const { bookingTitle, bookingDate, bookingAmount } = this.data;
    if (!bookingTitle.trim()) {
      wx.showToast({ title: '先写预订名称', icon: 'none' });
      return;
    }
    try {
      plansService.addBooking(this.planId, blockId, { title: bookingTitle, date: bookingDate, amount: bookingAmount });
    } catch (error) {
      wx.showToast({ title: error.message || '添加失败', icon: 'none' });
      return;
    }
    this.setData({ bookingTitle: '', bookingDate: '', bookingAmount: '' });
    this.refresh();
  },

  // ---------- 预算 ----------
  budgetNameInput(event) { this.setData({ budgetName: event.detail.value }); },
  budgetAmountInput(event) { this.setData({ budgetAmount: event.detail.value }); },
  toggleBudget(event) {
    const { block, id } = event.currentTarget.dataset;
    plansService.toggleBudgetEntry(this.planId, block, id);
    this.refresh();
  },
  addBudget(event) {
    const blockId = event.currentTarget.dataset.block;
    if (!this.data.budgetName.trim() || !this.data.budgetAmount) {
      wx.showToast({ title: '填好名目和金额', icon: 'none' });
      return;
    }
    plansService.addBudgetEntry(this.planId, blockId, this.data.budgetName, this.data.budgetAmount);
    this.setData({ budgetName: '', budgetAmount: '' });
    this.refresh();
  },

  // ---------- 问卷 ----------
  saveAnswer(event) {
    const { block, question } = event.currentTarget.dataset;
    plansService.saveFormAnswer(this.planId, block, question, event.detail.value);
  },
  chooseAnswer(event) {
    const { block, question, option } = event.currentTarget.dataset;
    plansService.saveFormAnswer(this.planId, block, question, option);
    this.refresh();
  },

  // ---------- 计划本身 ----------
  editPlan() { this.openEditor('plan', '', ''); },
  togglePlanStatus() {
    plansService.markPlanDone(this.planId);
    const plan = plansService.getPlan(this.planId);
    if (plan && plan.status === 'done') plansService.recordActivity('plan', `「${plan.title}」完成啦`);
    this.refresh();
    wx.showToast({ title: plan && plan.status === 'done' ? '已标记完成' : '重新打开计划', icon: 'none' });
  },
  removePlan() {
    wx.showModal({
      title: '删除这个计划？', content: '所有板块都会删除，关联的愿望保留。', confirmText: '删除', confirmColor: '#D85D3F',
      success: ({ confirm }) => {
        if (!confirm) return;
        editing.removePlan(this.planId);
        this.goBack();
      }
    });
  },
  goBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/plans/plans' }) }); },
  async remindPartner() {
    const remaining = this.data.progress.remaining;
    const plan = this.data.plan;
    if (!remaining) {
      wx.showToast({ title: '没有待准备的了', icon: 'none' });
      return;
    }
    try {
      const result = await notificationsService.planReminder(`${plan.title}还有${remaining}项待准备`);
      if (result && result.pushSent) wx.showToast({ title: '微信提醒已发送', icon: 'success' });
      else if (result) wx.showToast({ title: '已发到厨房消息', icon: 'success' });
      else wx.showToast({ title: '已记下提醒，绑定厨房后可推送', icon: 'none' });
    } catch (error) {
      wx.showToast({ title: error.message || '提醒发送失败', icon: 'none' });
      return;
    }
    plansService.recordActivity('plan', `我提醒了搭档：${plan.title}还有${remaining}项待准备`);
    this.refresh();
  }
});
