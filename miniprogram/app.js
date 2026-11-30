const env = require('./config/env');

App({
  onLaunch() {
    this.globalData.backendMode = env.backendMode;
    this.globalData.apiBaseUrl = env.apiBaseUrl;
    require('./services/sync').getClient().start();
    require('./services/sync-prompts').watchSyncDecisions();
  },
  onShow() {
    require('./services/sync').getClient().start();
    const state = require('./services/store').loadState();
    if (env.backendMode === 'rust' && state.identity.bound) {
      require('./services/kitchen').refreshKitchen().catch(() => {});
    }
  },
  onHide() { require('./services/sync').getClient().stop(); },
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
