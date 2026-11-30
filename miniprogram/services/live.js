const sync = require('./sync');
const media = require('./media');

// 页面不用再显示同步状态条：数据在后台静默同步，远端有变化（或图片加载完）时让页面自己刷新。
// 用法：onShow 里 this.followLive(() => this.refresh())，onHide/onUnload 里 this.unfollowLive()。
function followLive(page, onChange) {
  page.unfollowLive && page.unfollowLive();
  const unsubscribeSync = sync.getClient().subscribe(event => { if (event.changed) onChange(); });
  const unsubscribeMedia = media.subscribe(onChange);
  page.unfollowLive = () => { unsubscribeSync(); unsubscribeMedia(); };
}

module.exports = { followLive };
