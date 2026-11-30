const sync = require('./sync');

// 同步完全在后台进行，只有两种情况必须用户拍板：第一次把本机数据放上服务器，以及两端同时改了同一项。
// 登录过期也只需提示一次。用全局对话框代替原来每页常驻的状态条和「我的」里的同步卡片。
// 同一状态一分钟内只问一次，避免用户关掉对话框后被轮询反复打扰。
let last = { state: '', at: 0 };

function watchSyncDecisions() {
  const client = sync.getClient();
  client.subscribe(event => prompt(event));
  prompt(client.getStatus());
}

function prompt(status) {
  if (!status || !['migration', 'conflict', 'auth'].includes(status.state)) {
    if (status) last = { state: '', at: 0 };
    return;
  }
  if (last.state === status.state && Date.now() - last.at < 60000) return;
  last = { state: status.state, at: Date.now() };
  const done = () => {};
  if (status.state === 'migration') {
    wx.showModal({
      title: '把这台手机的数据放到厨房？',
      content: `本机：${status.localCounts}\n服务器：${status.serverCounts}\n「合并上传」两边内容都保留；「用服务器」会先备份本机旧数据再显示服务器内容。`,
      confirmText: '合并上传', cancelText: '用服务器',
      success: async ({ confirm }) => {
        try { await sync.getClient().connect(confirm ? 'import' : 'server'); }
        catch (error) { wx.showToast({ title: error.message || '连接失败，请稍后重试', icon: 'none' }); }
        done();
      },
      fail: done
    });
    return;
  }
  if (status.state === 'conflict') {
    shown = status.state;
    wx.showModal({
      title: `${status.conflicts.length} 项两边都改了`,
      content: '只处理冲突的那几项，其余修改照常合并。选前会先备份两端数据。',
      confirmText: '用本机版本', cancelText: '用服务器版本',
      success: ({ confirm }) => { sync.getClient().syncNow(confirm ? 'local' : 'server', status.revision); done(); },
      fail: done
    });
    return;
  }
  if (status.state === 'auth') {
    shown = status.state;
    wx.showModal({
      title: '登录已过期',
      content: '本机修改已保留，重新登录后继续同步。',
      confirmText: '重新登录',
      success: async ({ confirm }) => {
        if (!confirm) return;
        try { await require('./kitchen').bindIdentity(); } catch (error) { wx.showToast({ title: error.message || '登录失败', icon: 'none' }); }
        done();
      },
      fail: done
    });
  }
}

module.exports = { watchSyncDecisions };
