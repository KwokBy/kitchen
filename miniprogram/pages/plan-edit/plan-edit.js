const { EDITORS, validateFields } = require('../../data/plan-fields');
const { editedFields } = require('../../services/shared-data');
const editing = require('../../services/plan-editing');

Page({
  data: { fields: [], title: '', error: '', ready: false },
  onLoad(options) {
    this.planId = options.plan;
    this.kind = options.kind || 'plan';
    this.entryId = options.id || '';
    this.blockId = options.block || '';
    try {
      const editor = EDITORS[this.kind];
      if (!editor) throw new Error('不支持的编辑类型');
      const entry = editing.getEntry(this.planId, this.kind, this.entryId, this.blockId) || {};
      this.originalEntry = entry;
      const fields = editor.fields.map(field => {
        let value = entry[field.key];
        if (value == null) value = field.kind === 'boolean' ? false : field.options ? field.options[0].value : '';
        if (Array.isArray(value)) value = value.join('\n');
        return { ...field, value };
      });
      const title = `${this.entryId || this.kind === 'plan' ? '编辑' : '新增'}${editor.label}`;
      this.setData({ fields, title, ready: true });
      wx.setNavigationBarTitle({ title });
    } catch (error) {
      this.setData({ error: error.message });
    }
  },
  fieldInput(event) {
    this.setField(event.currentTarget.dataset.key, event.detail.value);
  },
  chooseOption(event) {
    this.setField(event.currentTarget.dataset.key, event.currentTarget.dataset.value);
  },
  clearDate(event) { this.setField(event.currentTarget.dataset.key, ''); },
  setField(key, value) {
    this.setData({ fields: this.data.fields.map(field => field.key === key ? { ...field, value } : field), error: '' });
  },
  save() {
    if (!this.data.ready || this.saving) return;
    const values = {};
    this.data.fields.forEach(field => { values[field.key] = field.value; });
    try {
      let changes = values;
      if (this.entryId || this.kind === 'plan') {
        const current = editing.getEntry(this.planId, this.kind, this.entryId, this.blockId);
        changes = editedFields(validateFields(this.kind, this.originalEntry), validateFields(this.kind, current), validateFields(this.kind, values));
      }
      editing.saveEntry(this.planId, this.kind, this.entryId, changes, this.blockId);
      this.saving = true;
      wx.navigateBack();
    } catch (error) {
      this.setData({ error: error.message });
      wx.showToast({ title: error.message, icon: 'none' });
    }
  },
  cancel() { wx.navigateBack(); }
});
