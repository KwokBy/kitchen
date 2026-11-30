const { followLive } = require('../../services/live');
const { loadState } = require('../../services/store');
const plansService = require('../../services/plans');
const { editedFields } = require('../../services/shared-data');

const TABS = [
  { key: 'all', label: '全部' },
  { key: 'me', label: '我想做的' },
  { key: 'partner', label: '她想做的' },
  { key: 'both', label: '我们都想做' }
];

Page({
  onHide() { if (this.unfollowLive) this.unfollowLive(); },
  onUnload() { if (this.unfollowLive) this.unfollowLive(); },
  data: { tabs: TABS, filter: 'all', wishes: [], showAdd: false, editId: '', addTitle: '', addCategory: '', addNote: '', addCover: '', categories: [], covers: [] },
  onLoad() {
    this.setData({ categories: plansService.WISH_CATEGORIES, covers: plansService.WISH_COVERS });
  },
  onShow() {
    followLive(this, () => this.refresh());
    this.refresh();
  },
  refresh() {
    const wishes = plansService.listWishes(this.data.filter).map(wish => ({
      ...wish,
      likedByMe: (wish.wantedBy || []).includes('me'),
      likedByPartner: (wish.wantedBy || []).includes('partner'),
      hasPlan: !!wish.convertedPlanId
    }));
    this.setData({ wishes });
  },
  setFilter(event) {
    this.setData({ filter: event.currentTarget.dataset.key }, () => this.refresh());
  },
  openAdd() {
    this.setData({ showAdd: true, editId: '', addTitle: '', addCategory: '', addNote: '', addCover: '' });
    getApp().setTabBarHidden(true);
  },
  editWish(event) {
    const wish = plansService.listWishes('all').find(item => item.id === event.currentTarget.dataset.id);
    if (!wish) return;
    this.originalWish = wish;
    this.setData({ showAdd: true, editId: wish.id, addTitle: wish.title, addCategory: wish.category, addNote: wish.note, addCover: wish.cover });
    getApp().setTabBarHidden(true);
  },
  closeAdd() {
    this.setData({ showAdd: false });
    getApp().setTabBarHidden(false);
  },
  noop() {},
  addTitleInput(event) { this.setData({ addTitle: event.detail.value }); },
  addNoteInput(event) { this.setData({ addNote: event.detail.value }); },
  setCategory(event) { this.setData({ addCategory: event.currentTarget.dataset.category }); },
  setCover(event) { this.setData({ addCover: event.currentTarget.dataset.cover }); },
  saveWish() {
    try {
      const values = { title: this.data.addTitle, category: this.data.addCategory || '其他', note: this.data.addNote, cover: this.data.addCover };
      if (this.data.editId) {
        const current = plansService.listWishes('all').find(item => item.id === this.data.editId);
        const changes = editedFields(this.originalWish, current, values);
        plansService.updateWish(this.data.editId, { ...current, ...changes });
      } else plansService.addWish(values);
    } catch (error) {
      wx.showToast({ title: error.message || '先写点什么', icon: 'none' });
      return;
    }
    this.closeAdd();
    this.refresh();
    wx.showToast({ title: '愿望已记下', icon: 'success' });
  },
  likeAsMe(event) {
    const liked = plansService.toggleWishLike(event.currentTarget.dataset.id, 'me');
    plansService.recordActivity('wish', liked ? '我把一个愿望标成了「我想要」' : '我取消了「我想要」');
    this.refresh();
  },
  likeAsPartner(event) {
    const liked = plansService.toggleWishLike(event.currentTarget.dataset.id, 'partner');
    plansService.recordActivity('wish', liked ? '她把一个愿望标成了「她想要」' : '她取消了「她想要」', 'partner');
    this.refresh();
  },
  convertToPlan(event) {
    const wish = (loadState().wishes || []).find(item => item.id === event.currentTarget.dataset.id);
    if (!wish) return;
    if (wish.convertedPlanId && plansService.getPlan(wish.convertedPlanId)) {
      wx.navigateTo({ url: `/pages/plan-detail/plan-detail?id=${wish.convertedPlanId}` });
      return;
    }
    plansService.convertWishToPlan(wish.id);
    const converted = (loadState().wishes || []).find(item => item.id === wish.id);
    wx.showToast({ title: '已变成计划，去补上细节', icon: 'none' });
    if (converted && converted.convertedPlanId) {
      wx.navigateTo({ url: `/pages/plan-detail/plan-detail?id=${converted.convertedPlanId}` });
    }
    this.refresh();
  },
  removeWish(event) {
    wx.showModal({
      title: '划掉这个愿望？',
      content: '划掉后不会保留在清单里。',
      confirmColor: '#D85D3F',
      success: ({ confirm }) => {
        if (!confirm) return;
        plansService.removeWish(event.currentTarget.dataset.id);
        this.refresh();
      }
    });
  }
});
