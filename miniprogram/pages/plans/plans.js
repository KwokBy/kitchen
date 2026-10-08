const { loadState } = require('../../services/store');
const plansService = require('../../services/plans');
const { formatDate } = require('../../utils/date');

const TYPE_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'travel', label: '旅行' },
  { key: 'life', label: '生活' },
  { key: 'anniversary', label: '纪念日' },
  { key: 'custom', label: '自定义' }
];
const TYPE_OPTIONS = [
  { key: 'travel', label: '旅行' },
  { key: 'life', label: '生活' },
  { key: 'anniversary', label: '纪念日' },
  { key: 'custom', label: '自定义' }
];

Page({
  data: { filters: TYPE_FILTERS, typeOptions: TYPE_OPTIONS, filter: 'all', planCards: [], wishCount: 0, showCreate: false, createTitle: '', createType: 'travel', createUseTemplate: false, startDate: '', endDate: '', minDate: '', today: '' },
  onShow() {
    if (this.getTabBar && this.getTabBar()) this.getTabBar().setData({ selected: 2, hidden: false });
    this.refresh();
  },
  refresh() {
    const state = loadState();
    const today = formatDate(new Date());
    const list = plansService.sortedPlans().filter(plan => this.data.filter === 'all' || plan.type === this.data.filter);
    this.setData({
      today,
      minDate: today,
      planCards: list.map(plan => {
        const progress = plansService.progressOf(plan);
        return {
          id: plan.id,
          title: plan.title,
          cover: plan.cover,
          typeLabel: plan.typeLabel,
          status: plan.status,
          statusLabel: plan.statusLabel,
          dateText: plansService.dateRangeText(plan),
          countdown: plansService.countdownText(plan),
          done: progress.done,
          total: progress.total,
          percent: progress.percent
        };
      }),
      wishCount: (state.wishes || []).length
    });
  },
  setFilter(event) { this.setData({ filter: event.currentTarget.dataset.key }, () => this.refresh()); },
  goWishlist() { wx.navigateTo({ url: '/pages/wishlist/wishlist' }); },
  openPlan(event) { wx.navigateTo({ url: `/pages/plan-detail/plan-detail?id=${event.currentTarget.dataset.id}` }); },
  openCreate() {
    this.setData({ showCreate: true, createTitle: '', createType: 'travel', createUseTemplate: false, startDate: '', endDate: '' });
    getApp().setTabBarHidden(true);
  },
  closeCreate() {
    this.setData({ showCreate: false });
    getApp().setTabBarHidden(false);
  },
  noop() {},
  setCreateType(event) { this.setData({ createType: event.currentTarget.dataset.type, createUseTemplate: false }); },
  toggleTemplate() { this.setData({ createUseTemplate: !this.data.createUseTemplate }); },
  onStartDate(event) {
    const startDate = event.detail.value;
    const endDate = this.data.endDate && this.data.endDate >= startDate ? this.data.endDate : '';
    this.setData({ startDate, endDate });
  },
  onEndDate(event) { this.setData({ endDate: event.detail.value }); },
  onCreateTitle(event) { this.setData({ createTitle: event.detail.value }); },
  async confirmCreate() {
    const { createTitle, createType, createUseTemplate, startDate, endDate } = this.data;
    if (!createTitle.trim()) {
      wx.showToast({ title: '先给计划起个名字', icon: 'none' });
      return;
    }
    let plan;
    try {
      plan = plansService.createPlan({ title: createTitle, type: createType, startDate: createUseTemplate ? '' : startDate, endDate: createUseTemplate ? '' : endDate, useXinjiangTemplate: createType === 'travel' && createUseTemplate });
    } catch (error) {
      wx.showToast({ title: error.message || '创建失败', icon: 'none' });
      return;
    }
    this.closeCreate();
    this.refresh();
    wx.navigateTo({ url: `/pages/plan-detail/plan-detail?id=${plan.id}` });
  }
});
