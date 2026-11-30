const { followLive } = require('../../services/live');
const { loadState } = require('../../services/store');
const { formatDate } = require('../../utils/date');
const { isPlannedOn, isDoneOn } = require('../../utils/schedule');
const plansService = require('../../services/plans');
const media = require('../../services/media');

function greetingText(date) {
  const hour = date.getHours();
  if (hour < 5) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

Page({
  onHide() { if (this.unfollowLive) this.unfollowLive(); },
  onUnload() { if (this.unfollowLive) this.unfollowLive(); },
  data: { greeting: '', todayDishCount: 0, todayDishes: [], plan: null, wishCount: 0, bothWishCount: 0, activities: [], dateText: '' },
  onShow() {
    followLive(this, () => this.refresh());
    if (this.getTabBar && this.getTabBar()) this.getTabBar().setData({ selected: 0, hidden: false });
    this.refresh();
  },
  refresh() {
    const state = loadState();
    const now = new Date();
    const today = formatDate(now);
    const plannedToday = state.dishes.filter(dish => isPlannedOn(dish, today));
    const doneToday = state.dishes.filter(dish => !isPlannedOn(dish, today) && isDoneOn(dish, today));
    const doneCount = doneToday.length;
    const mealDishes = plannedToday.length ? plannedToday : doneToday;
    const todayDishes = mealDishes.map(dish => ({ id: dish.id, name: dish.name, plateImage: `/assets/plates/${dish.plate || 'sage'}.png`, image: media.displayImage(dish.image) }));
    const nextPlan = plansService.sortedPlans().find(plan => plan.status !== 'done') || null;
    let planCard = null;
    if (nextPlan) {
      const progress = plansService.progressOf(nextPlan);
      planCard = {
        id: nextPlan.id,
        title: nextPlan.title,
        cover: nextPlan.cover,
        typeLabel: nextPlan.typeLabel,
        countdown: plansService.countdownText(nextPlan),
        dateText: plansService.dateRangeText(nextPlan),
        done: progress.done,
        total: progress.total,
        remaining: progress.remaining,
        percent: progress.percent
      };
    }
    const wishes = state.wishes || [];
    const bothWishCount = wishes.filter(wish => (wish.wantedBy || []).includes('me') && (wish.wantedBy || []).includes('partner') && !wish.convertedPlanId).length;
    this.setData({
      greeting: greetingText(now),
      dateText: `${now.getMonth() + 1}月${now.getDate()}日 · 我们的小家`,
      todayDishCount: todayDishes.length,
      todayDishes: todayDishes.slice(0, 3),
      mealSub: plannedToday.length && doneCount
        ? `${plannedToday.length} 道已安排，${doneCount} 道已做好`
        : plannedToday.length
          ? `${plannedToday.length} 道菜已安排，做完记得更新冰箱`
          : doneCount
            ? `今天做了 ${doneCount} 道菜，都记好啦`
            : '还没安排，去菜单挑几道',
      plan: planCard,
      wishCount: wishes.length,
      bothWishCount,
      wishSub: bothWishCount
        ? `攒了 ${wishes.length} 个愿望，都想要的还有 ${bothWishCount} 个`
        : `攒了 ${wishes.length} 个愿望，记下想一起做的事`,
      activities: plansService.recentActivities(4).map(item => ({
        ...item,
        timeText: item.at ? item.at.slice(5, 16).replace('T', ' ') : ''
      }))
    });
  },
  goKitchen() { wx.switchTab({ url: '/pages/kitchen/kitchen' }); },
  goPlan() { if (this.data.plan) wx.navigateTo({ url: `/pages/plan-detail/plan-detail?id=${this.data.plan.id}` }); },
  goPlans() { wx.switchTab({ url: '/pages/plans/plans' }); },
  goWishlist() { wx.navigateTo({ url: '/pages/wishlist/wishlist' }); }
});
