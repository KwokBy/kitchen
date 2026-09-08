Component({
  data: {
    selected: 0,
    hidden: false,
    items: [
      { path: '/pages/home/home', text: '首页', icon: '/assets/tabbar/home.png', activeIcon: '/assets/tabbar/home-active.png' },
      { path: '/pages/kitchen/kitchen', text: '厨房', icon: '/assets/tabbar/kitchen.png', activeIcon: '/assets/tabbar/kitchen-active.png' },
      { path: '/pages/plans/plans', text: '计划', icon: '/assets/tabbar/plans.png', activeIcon: '/assets/tabbar/plans-active.png' },
      { path: '/pages/profile/profile', text: '我的', icon: '/assets/tabbar/profile.png', activeIcon: '/assets/tabbar/profile-active.png' }
    ]
  },
  methods: {
    switchTab(event) {
      const index = Number(event.currentTarget.dataset.index);
      const path = this.data.items[index].path;
      this.setData({ selected: index });
      wx.switchTab({ url: path });
    }
  }
});
