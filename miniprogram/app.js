const env = require('./config/env');

App({
  onLaunch() {
    this.globalData.backendMode = env.backendMode;
    this.globalData.apiBaseUrl = env.apiBaseUrl;
  },
  setTabBarHidden(hidden) {
    const pages = getCurrentPages();
    const page = pages[pages.length - 1];
    if (page && typeof page.getTabBar === 'function') {
      const tabBar = page.getTabBar();
      if (tabBar) tabBar.setData({ hidden: !!hidden });
    }
  },
  globalData: {
    backendMode: 'local',
    apiBaseUrl: '',
    openWishPicker: false,
    openAddChoiceDate: ''
  }
});
