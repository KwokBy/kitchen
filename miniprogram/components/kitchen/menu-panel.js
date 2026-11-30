const { loadState, updateState } = require('../../services/store');
const { formatDate, dateChoices } = require('../../utils/date');
const { planDatesOf, isPlannedOn, isDoneOn, doneDatesOf, addPlanDate, removePlanDate } = require('../../utils/schedule');
const notifications = require('../../services/notifications');
const media = require('../../services/media');

const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

function withWishText(dish) {
  const wantedBy = Array.isArray(dish.wantedBy) ? dish.wantedBy : [];
  const me = wantedBy.includes('me');
  const partner = wantedBy.includes('partner');
  const wishText = me && partner ? '我和她都想吃' : me ? '我想吃' : '她想吃';
  const plate = dish.plate || 'sage';
  const planDates = planDatesOf(dish);
  return { ...dish, image: media.displayImage(dish.image), planDates, plate, plateImage: `/assets/plates/${plate}.png`, wishText };
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    active: { type: Boolean, value: false, observer(value) { if (value && this.refreshOnActive) this.refreshOnActive(); } }
  },
  data: {
    dishes: [], selectedIndex: 0, selectedDish: null, weekDays: [], dateOptions: [],
    plannedCount: 0, showArrange: false, arrangeDate: '', showPicker: false,
    pickerMode: 'all', pickerDishes: [], pickerSelectedIds: [],
    pickerDate: '', showDay: false, activeDay: { label: '', value: '', dishes: [], doneDishes: [] },
    tableMotion: '', plateMotion: '', showAddChoice: false, addChoiceDate: '',
    showAllDays: false, allDays: []
  },
  lifetimes: {
    attached() { this.refreshOnShow(); },
    detached() { clearTimeout(this.menuMotionTimer); getApp().setTabBarHidden(false); }
  },
  pageLifetimes: {
    show() { this.refreshOnShow(); }
  },
  methods: {
    refreshOnShow() {
      this.refresh();
      if (getApp().globalData.openWishPicker) {
        getApp().globalData.openWishPicker = false;
        this.openPicker();
      }
      if (getApp().globalData.openAddChoiceDate) {
        const addChoiceDate = getApp().globalData.openAddChoiceDate;
        getApp().globalData.openAddChoiceDate = '';
        this.setTabHidden(true);
        this.setData({ showAddChoice: true, addChoiceDate });
      }
    },
    refreshOnActive() { this.refresh(); },
    refresh() {
      const state = loadState();
      const dishes = state.dishes.map(withWishText);
      const selectedIndex = Math.min(this.data.selectedIndex, Math.max(0, dishes.length - 1));
      const selectedDish = dishes[selectedIndex] || null;
      const dateOptions = dateChoices();
      const weekDays = dateOptions.map(day => ({ ...day, dateText: day.value.slice(5).replace('-', '/'), dishes: dishes.filter(dish => isPlannedOn(dish, day.value)) }));
      const plannedCount = dishes.filter(dish => dateOptions.some(day => isPlannedOn(dish, day.value))).length;
      this.setData({ dishes, selectedIndex, selectedDish, dateOptions, weekDays, plannedCount });
      if (this.data.showAllDays) this.setData({ allDays: this.buildAllDays() });
      if (this.data.showDay) this.setData({ activeDay: this.buildDayCard(this.data.activeDay.value) });
    },
    selectDish(event) {
      const selectedIndex = Number(event.currentTarget.dataset.index);
      this.animateSelection(selectedIndex);
    },
    animateSelection(selectedIndex) {
      if (selectedIndex === this.data.selectedIndex) return;
      const direction = selectedIndex > this.data.selectedIndex ? 'forward' : 'backward';
      clearTimeout(this.menuMotionTimer);
      this.setData({ tableMotion: '', plateMotion: '' }, () => {
        this.setData({
          selectedIndex,
          selectedDish: this.data.dishes[selectedIndex],
          tableMotion: `table-spin-${direction}`,
          plateMotion: `plate-enter-${direction}`
        });
        this.menuMotionTimer = setTimeout(() => this.setData({ tableMotion: '', plateMotion: '' }), 520);
      });
    },
    onMenuTouchStart(event) {
      const touch = event.touches && event.touches[0];
      if (touch) this.menuTouchStart = { x: touch.clientX, y: touch.clientY };
    },
    onMenuTouchEnd(event) {
      const touch = event.changedTouches && event.changedTouches[0];
      const start = this.menuTouchStart;
      this.menuTouchStart = null;
      if (!touch || !start || this.data.dishes.length < 2) return;
      const distanceX = touch.clientX - start.x;
      const distanceY = touch.clientY - start.y;
      if (Math.abs(distanceX) < 45 || Math.abs(distanceX) <= Math.abs(distanceY) * 1.2) return;
      const nextIndex = distanceX < 0
        ? Math.min(this.data.selectedIndex + 1, this.data.dishes.length - 1)
        : Math.max(this.data.selectedIndex - 1, 0);
      this.animateSelection(nextIndex);
    },
    setTabHidden(hidden) { getApp().setTabBarHidden(hidden); },
    addDish() { this.setTabHidden(true); this.setData({ showAddChoice: true, addChoiceDate: '' }); },
    chooseExistingDish() {
      const pickerDate = this.data.addChoiceDate || (this.data.dateOptions[0] && this.data.dateOptions[0].value) || '';
      this.setData({ showAddChoice: false, showPicker: true, pickerDate, pickerSelectedIds: [] });
      this.updatePicker('all');
    },
    createNewDish() {
      const planDate = this.data.addChoiceDate;
      this.closeSheets();
      wx.navigateTo({ url: `/pages/dish-edit/dish-edit${planDate ? `?planDate=${planDate}` : ''}` });
    },
    editDish() { if (this.data.selectedDish) wx.navigateTo({ url: `/pages/dish-edit/dish-edit?id=${this.data.selectedDish.id}` }); },
    arrangeDish() {
      if (!this.data.selectedDish) return;
      this.setTabHidden(true);
      this.setData({ showArrange: true, arrangeDate: this.data.dateOptions[0].value });
    },
    chooseArrangeDate(event) { this.setData({ arrangeDate: event.currentTarget.dataset.date }); },
    async confirmArrange() {
      const selectedDish = this.data.selectedDish;
      updateState(state => { const dish = state.dishes.find(item => item.id === selectedDish.id); if (dish) addPlanDate(dish, this.data.arrangeDate); });
      const label = this.data.dateOptions.find(item => item.value === this.data.arrangeDate).label;
      this.closeSheets(); this.refresh();
      let notified = false;
      if (loadState().kitchen && loadState().kitchen.role === 'member') {
        try { await notifications.sendMenuReady(this.data.arrangeDate, [selectedDish.name]); notified = true; } catch (_) {}
      }
      wx.showToast({ title: notified ? `已安排${label}并通知` : `已安排${label}`, icon: 'success' });
    },
    openPicker() {
      const pickerDate = this.data.dateOptions[0] ? this.data.dateOptions[0].value : '';
      this.setTabHidden(true);
      this.setData({ showPicker: true, pickerDate, pickerSelectedIds: [] }); this.updatePicker('all');
    },
    changePickerMode(event) { this.updatePicker(event.currentTarget.dataset.mode); },
    updatePicker(pickerMode) {
      let pickerDishes = this.data.dishes;
      if (pickerMode === 'me') pickerDishes = pickerDishes.filter(dish => dish.wantedBy.includes('me'));
      if (pickerMode === 'both') pickerDishes = pickerDishes.filter(dish => dish.wantedBy.includes('me') && dish.wantedBy.includes('partner'));
      const selected = new Set(this.data.pickerSelectedIds);
      this.setData({ pickerMode, pickerDishes: pickerDishes.map(dish => ({ ...dish, isSelected: selected.has(dish.id) })) });
    },
    selectPickerDish(event) {
      const dishId = event.currentTarget.dataset.id;
      const pickerSelectedIds = this.data.pickerSelectedIds.includes(dishId)
        ? this.data.pickerSelectedIds.filter(id => id !== dishId)
        : [...this.data.pickerSelectedIds, dishId];
      const selected = new Set(pickerSelectedIds);
      this.setData({ pickerSelectedIds, pickerDishes: this.data.pickerDishes.map(dish => ({ ...dish, isSelected: selected.has(dish.id) })) });
    },
    choosePickerDate(event) { this.setData({ pickerDate: event.currentTarget.dataset.date }); },
    async confirmPicker() {
      const selectedIds = new Set(this.data.pickerSelectedIds);
      if (!selectedIds.size) return;
      const selectedDishes = this.data.dishes.filter(dish => selectedIds.has(dish.id));
      updateState(state => state.dishes.forEach(dish => { if (selectedIds.has(dish.id)) addPlanDate(dish, this.data.pickerDate); }));
      const count = selectedIds.size;
      this.closeSheets(); this.refresh();
      let notified = false;
      if (loadState().kitchen && loadState().kitchen.role === 'member') {
        try { await notifications.sendMenuReady(this.data.pickerDate, selectedDishes.map(dish => dish.name)); notified = true; } catch (_) {}
      }
      wx.showToast({ title: notified ? `已安排${count}道并通知` : `已安排${count}道菜`, icon: 'success' });
    },
    openDay(event) { this.openDayByDate(event.currentTarget.dataset.date); },
    openDayByDate(date) {
      if (!date) return;
      const day = this.buildDayCard(date);
      this.setTabHidden(true);
      this.setData({ showDay: true, showAllDays: false, activeDay: day });
    },
    buildDayCard(date) {
      const [year, month, day] = date.split('-').map(Number);
      const dateText = `${month}月${day}日 周${WEEKDAY_LABELS[new Date(year, month - 1, day).getDay()]}`;
      const today = formatDate(new Date());
      const diff = Math.round((new Date(`${date}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000);
      const relative = diff === 0 ? '今天' : diff === 1 ? '明天' : diff === -1 ? '昨天' : diff < 0 ? `${-diff}天前` : `${diff}天后`;
      return {
        label: diff === 0 || diff === 1 ? relative : `${dateText} · ${relative}`,
        value: date,
        dateText,
        relative,
        dishes: this.data.dishes.filter(dish => isPlannedOn(dish, date)),
        doneDishes: this.data.dishes.filter(dish => isDoneOn(dish, date))
      };
    },
    openAllDays() {
      this.setTabHidden(true);
      this.setData({ showAllDays: true, allDays: this.buildAllDays() });
    },
    buildAllDays() {
      const today = formatDate(new Date());
      const map = {};
      this.data.dishes.forEach(dish => {
        planDatesOf(dish).forEach(date => { (map[date] = map[date] || { planned: [], done: [] }).planned.push(dish); });
        doneDatesOf(dish).forEach(date => { (map[date] = map[date] || { planned: [], done: [] }).done.push(dish); });
      });
      const dates = Object.keys(map);
      const future = dates.filter(date => date >= today).sort();
      const past = dates.filter(date => date < today).sort().reverse();
      return [...future, ...past].map(date => {
        const card = this.buildDayCard(date);
        const dishes = [
          ...card.doneDishes.map(dish => ({ ...dish, tag: '已做好' })),
          ...card.dishes.map(dish => ({ ...dish, tag: date < today ? '没做' : '计划中' }))
        ];
        return { date, dateText: card.dateText, relative: card.relative, dishes };
      });
    },
    editDayDish(event) { this.closeSheets(); wx.navigateTo({ url: `/pages/dish-edit/dish-edit?id=${event.currentTarget.dataset.id}` }); },
    unscheduleDish(event) {
      const dishId = event.currentTarget.dataset.id;
      updateState(state => { const dish = state.dishes.find(item => item.id === dishId); if (dish) removePlanDate(dish, this.data.activeDay.value); });
      this.setData({ activeDay: { ...this.data.activeDay, dishes: this.data.activeDay.dishes.filter(item => item.id !== dishId) } });
      this.refresh();
    },
    addDishToDay() { const date = this.data.activeDay.value; this.closeSheets(); this.setTabHidden(true); this.setData({ showAddChoice: true, addChoiceDate: date }); },
    openBasket() { this.triggerEvent('segment', { segment: 'fridge' }); },
    closeSheets() { this.setTabHidden(false); this.setData({ showArrange: false, showPicker: false, showDay: false, showAddChoice: false, showAllDays: false }); },
    noop() {},
    removeDish() {
      if (!this.data.selectedDish) return;
      wx.showModal({ title: '移出这道菜？', content: '移出后不会保留在菜库中。', confirmColor: '#D85D3F', success: ({ confirm }) => {
        if (!confirm) return;
        updateState(state => { state.dishes = state.dishes.filter(item => item.id !== this.data.selectedDish.id); });
        this.setData({ selectedIndex: 0 }); this.refresh();
      }});
    }
  }
});
