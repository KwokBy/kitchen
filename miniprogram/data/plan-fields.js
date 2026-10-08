const OWNER_OPTIONS = [{ value: 'me', label: '我' }, { value: 'partner', label: '她' }];
const TYPE_OPTIONS = [{ value: 'travel', label: '旅行' }, { value: 'life', label: '生活' }, { value: 'anniversary', label: '纪念日' }, { value: 'custom', label: '自定义' }];
const field = (key, label, kind = 'text', required = false) => ({ key, label, kind, required });
const owner = { key: 'owner', label: '负责人', kind: 'choice', options: OWNER_OPTIONS };

// Shared by the native editor and storage validation so editable fields stay aligned.
const EDITORS = {
  plan: { label: '计划', fields: [
    field('title', '计划名称', 'text', true),
    { key: 'type', label: '类型', kind: 'choice', options: TYPE_OPTIONS },
    field('startDate', '开始日期', 'date'), field('endDate', '结束日期', 'date'), field('note', '备注', 'textarea')
  ] },
  todos: { label: '待办', fields: [field('title', '待办内容', 'text', true), owner, field('dueDate', '截止日期', 'date')] },
  checklist: { label: '物资', fields: [
    field('name', '物资名称', 'text', true), field('category', '分类'), field('quantity', '数量'), owner,
    field('needBuy', '需要购买', 'boolean'), field('note', '备注', 'textarea')
  ] },
  bookings: { label: '预订', fields: [
    field('title', '预订名称', 'text', true), field('typeLabel', '类型'), field('subtitle', '详情', 'textarea'),
    field('date', '开始日期', 'date'), field('endDate', '结束日期', 'date'), field('amount', '金额', 'number'), field('note', '备注', 'textarea')
  ] },
  budget: { label: '预算', fields: [field('name', '名目', 'text', true), field('amount', '金额', 'number', true)] },
  itinerary: { label: '行程', fields: [
    field('date', '日期', 'date', true), field('city', '城市 / 路线', 'text', true), field('title', '当天安排', 'text', true),
    field('traffic', '交通', 'textarea'), field('stay', '住宿'), field('scenes', '地点清单（每行一项）', 'lines')
  ] },
  forms: { label: '问卷', fields: [field('title', '问卷名称', 'text', true), owner] },
  questions: { label: '问题', fields: [
    field('label', '问题内容', 'text', true),
    { key: 'type', label: '回答类型', kind: 'choice', options: [{ value: 'text', label: '文字' }, { value: 'choice', label: '单选' }] },
    field('options', '选项（每行一项）', 'lines')
  ] }
};

function validateFields(kind, values) {
  const editor = EDITORS[kind];
  if (!editor) throw new Error('不支持的编辑类型');
  const result = {};
  editor.fields.forEach(item => {
    const raw = values[item.key];
    if (item.kind === 'boolean') {
      result[item.key] = !!raw;
    } else if (item.kind === 'lines') {
      result[item.key] = [...new Set((Array.isArray(raw) ? raw : String(raw || '').split('\n')).map(value => value.trim()).filter(Boolean))];
    } else if (item.kind === 'number') {
      const number = Number(raw || 0);
      if (!Number.isFinite(number) || number < 0 || (item.required && number === 0)) throw new Error(`${item.label}需要${item.required ? '大于' : '不小于'}零`);
      result[item.key] = Math.round(number * 100) / 100;
    } else {
      const value = String(raw == null ? '' : raw).trim();
      if (item.required && !value) throw new Error(`请填写${item.label}`);
      if (item.kind === 'date' && value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value)) throw new Error(`${item.label}无效`);
      if (item.kind === 'choice' && !item.options.some(option => option.value === value)) throw new Error(`请选择${item.label}`);
      result[item.key] = value;
    }
  });
  const start = result.startDate || result.date;
  if (result.endDate && (!start || result.endDate < start)) throw new Error('结束日期不能早于开始日期');
  if (kind === 'questions' && result.type === 'choice' && result.options.length < 2) throw new Error('单选题至少需要两个选项');
  return result;
}

module.exports = { EDITORS, validateFields };
