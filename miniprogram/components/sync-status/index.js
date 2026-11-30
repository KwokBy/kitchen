const sync = require('../../services/sync');
const media = require('../../services/media');
const LABELS = {
  syncing: '正在同步服务器', synced: '已保存到服务器', pending: '本机修改待上传',
  migration: '本机数据尚未迁移', conflict: '两端修改有冲突', error: '同步失败，修改已保留在本机',
  auth: '登录已过期，修改待同步', unbound: '未连接厨房，数据仅在本机'
};
Component({
  data: { status: 'local', label: '' },
  lifetimes: {
    attached() {
      this.updateStatus();
      this.unsubscribe = sync.getClient().subscribe(event => {
        this.updateStatus();
        if (event.changed) this.triggerEvent('change');
      });
      this.unsubscribeMedia = media.subscribe(() => this.triggerEvent('change'));
    },
    detached() {
      if (this.unsubscribe) this.unsubscribe();
      if (this.unsubscribeMedia) this.unsubscribeMedia();
    }
  },
  methods: {
    updateStatus() {
      const status = sync.getClient().getStatus();
      this.setData({ status: status.state, label: LABELS[status.state] || '' });
    },
    openSync() {
      if (['synced', 'pending', 'error'].includes(this.data.status)) {
        media.retryImages();
        sync.getClient().syncNow();
      } else if (this.data.status !== 'syncing') wx.switchTab({ url: '/pages/profile/profile' });
    }
  }
});
