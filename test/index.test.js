const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  wrapVariable,
  findTemplateMatches,
  resolveVariableLabel,
  buildConditionExpression,
  parseConditionExpression,
  formatConditionBadge,
  findConditionMatches,
  wrapConditionEvaluate,
  readClausesFromAttributes,
  parseForExpression,
  buildForExpression,
  formatForBadge,
  wrapForEvaluate,
  findForMatches,
  validateTemplateHtml,
  findUnbalancedTemplateTags,
  renderTemplate,
  htmlToText,
  textToHtml,
  TEMPLATE_CONDITION_CLAUSES_ATTR,
  TEMPLATE_CONDITION_JOINER_ATTR
} = require('../dist/index.js');

test('wrapVariable 输出 Liquid 变量，非法路径返回空串', () => {
  assert.equal(wrapVariable('user.name'), '{{ user.name }}');
  assert.equal(wrapVariable('content', 'raw'), '{{ content | raw }}');
  assert.equal(wrapVariable('content', 'escape'), '{{ content | raw }}');
  assert.equal(wrapVariable('1abc'), '');
});

test('findTemplateMatches 只识别白名单输出', () => {
  const matches = findTemplateMatches('你好 {{ name }}，{{ html | raw }}，{{ name | upcase }}');
  assert.deepEqual(
    matches.map(({ name, kind }) => ({ name, kind })),
    [
      { name: 'name', kind: 'interpolate' },
      { name: 'html', kind: 'raw' }
    ]
  );
});

test('resolveVariableLabel 按 variables 取 label', () => {
  assert.equal(resolveVariableLabel('name', 'interpolate', [{ name: 'name', label: '姓名' }]), '姓名');
  assert.equal(resolveVariableLabel('other'), 'other');
});

test('条件表达式构建与解析互逆', () => {
  const input = {
    joiner: 'or',
    clauses: [
      { subject: 'isVip', operator: 'truthy' },
      { subject: 'level', operator: 'eq', value: "gold's" },
      { subject: 'score', operator: 'neq', value: 10 }
    ]
  };
  const expr = buildConditionExpression(input);
  assert.equal(expr, "isVip or level == 'gold\\'s' or score != 10");
  const parsed = parseConditionExpression(expr);
  assert.equal(parsed.joiner, 'or');
  assert.deepEqual(parsed.clauses, [
    { subject: 'isVip', operator: 'truthy', value: '' },
    { subject: 'level', operator: 'eq', value: "gold's" },
    { subject: 'score', operator: 'neq', value: '10' }
  ]);
  assert.equal(parseConditionExpression('a and b or c'), null);

  const compareExpr = buildConditionExpression({
    clauses: [
      { subject: 'forloop.length', operator: 'gt', value: 1 },
      { subject: 'score', operator: 'lte', value: 90 }
    ]
  });
  assert.equal(compareExpr, 'forloop.length > 1 and score <= 90');
  assert.deepEqual(parseConditionExpression(compareExpr).clauses, [
    { subject: 'forloop.length', operator: 'gt', value: '1' },
    { subject: 'score', operator: 'lte', value: '90' }
  ]);
  assert.equal(parseConditionExpression('a >= 2').operator, 'gte');
  assert.equal(parseConditionExpression('a < 3').operator, 'lt');
});

test('formatConditionBadge 生成展示文案', () => {
  assert.equal(
    formatConditionBadge(
      {
        clauses: [
          { subject: 'phone', operator: 'filled' },
          { subject: 'isVip', operator: 'truthy' }
        ]
      },
      [{ name: 'phone', label: '手机' }]
    ),
    '手机有值 且 isVip为真'
  );
  assert.equal(formatConditionBadge({ subject: 'forloop.length', operator: 'gt', value: '1' }), 'forloop.length>1');
  assert.equal(formatConditionBadge({ subject: 'score', operator: 'gte', value: '80' }), 'score≥80');
});

test('findConditionMatches 识别 if/else 与块级标记', () => {
  const text = '前 {% if isVip %}尊贵{% else %}普通{% endif %} 后 {% # ck-layout:block %}{% if name != blank %}<p>x</p>{% endif %}';
  const [inline, block] = findConditionMatches(text);
  assert.equal(inline.hasElse, true);
  assert.equal(inline.thenHtml, '尊贵');
  assert.equal(inline.elseHtml, '普通');
  assert.equal(inline.layout, 'inline');
  assert.equal(block.layout, 'block');
  assert.equal(block.operator, 'filled');
});

test('wrapConditionEvaluate 与 readClausesFromAttributes', () => {
  assert.equal(wrapConditionEvaluate({ subject: 'a', operator: 'empty', hasElse: true, thenHtml: 'x', elseHtml: 'y' }), '{% if a == blank %}x{% else %}y{% endif %}');
  const attrs = {
    [TEMPLATE_CONDITION_CLAUSES_ATTR]: JSON.stringify([{ subject: 'a', operator: 'eq', value: '1' }]),
    [TEMPLATE_CONDITION_JOINER_ATTR]: 'or'
  };
  assert.deepEqual(
    readClausesFromAttributes(name => attrs[name]),
    { clauses: [{ subject: 'a', operator: 'eq', value: '1' }], joiner: 'or' }
  );
});

test('for 表达式构建与解析', () => {
  assert.deepEqual(parseForExpression('item in roles'), { item: 'item', collection: 'roles' });
  assert.deepEqual(parseForExpression(' row in company.roles '), { item: 'row', collection: 'company.roles' });
  assert.equal(parseForExpression('x in (1..3)'), null);
  assert.equal(parseForExpression('x in list limit:2'), null);
  assert.equal(buildForExpression({ item: 'item', collection: 'roles' }), 'item in roles');
  assert.equal(buildForExpression({ item: '1bad', collection: 'roles' }), '');
  assert.equal(formatForBadge({ item: 'item', collection: 'roles' }, [{ name: 'roles', label: '岗位列表' }]), 'item ← 岗位列表');
});

test('findForMatches / wrapForEvaluate 识别嵌套、else 与块级标记', () => {
  assert.equal(wrapForEvaluate({ item: 'item', collection: 'roles', thenHtml: '{{ item.name }}' }), '{% for item in roles %}{{ item.name }}{% endfor %}');
  assert.equal(wrapForEvaluate({ item: 'item', collection: 'roles', hasElse: true, thenHtml: 'x', elseHtml: 'empty', layout: 'block' }), '{% # ck-layout:loop-block %}{% for item in roles %}x{% else %}empty{% endfor %}');
  const text = '前 {% for item in roles %}{{ item.name }}{% else %}无{% endfor %} 后 {% # ck-layout:loop-block %}{% for g in groups %}{% for x in g.items %}{{ x }}{% endfor %}{% endfor %}';
  const [inline, block] = findForMatches(text);
  assert.equal(inline.hasElse, true);
  assert.equal(inline.thenHtml, '{{ item.name }}');
  assert.equal(inline.elseHtml, '无');
  assert.equal(inline.layout, 'inline');
  assert.equal(block.layout, 'block');
  assert.equal(block.item, 'g');
  assert.equal(block.collection, 'groups');
  assert.match(block.thenHtml, /\{%\s*for\s+x\s+in\s+g\.items\s*%\}/);
});

test('validateTemplateHtml 白名单校验', () => {
  assert.deepEqual(validateTemplateHtml('<p>{{ name }}{% if a %}x{% else %}y{% endif %}</p>'), { ok: true });
  assert.deepEqual(validateTemplateHtml('{% for i in list %}{{ i }}-{{ forloop.index }}{% endfor %}'), { ok: true });
  assert.deepEqual(validateTemplateHtml('{% # ck-layout:loop-block %}{% for item in roles %}{{ item.name }}{% else %}empty{% endfor %}'), { ok: true });
  assert.deepEqual(validateTemplateHtml('{% for item in list %}{% if forloop.index > 3 %}x{% endif %}{% endfor %}'), { ok: true });
  assert.deepEqual(validateTemplateHtml('{% if forloop.length >= 2 %}ok{% endif %}'), { ok: true });
  assert.deepEqual(validateTemplateHtml('{% if forloop.index &gt; 2 %}x{% endif %}'), { ok: true });
  assert.deepEqual(validateTemplateHtml(`${'x'.repeat(1700)}{% if forloop.index&gt;2 %}y{% endif %}`), { ok: true });
  assert.equal(validateTemplateHtml('{{ name | upcase }}').ok, false);
  assert.equal(validateTemplateHtml('{% for i in (1..3) %}{% endfor %}').ok, false);
  assert.equal(validateTemplateHtml('{% for i in list limit:2 %}{% endfor %}').ok, false);
  assert.equal(validateTemplateHtml('{{- name }}').ok, false);
  assert.equal(validateTemplateHtml('{% if a %}x').ok, false);
  assert.equal(validateTemplateHtml('{% if a >>> 1 %}x{% endif %}').ok, false);
  assert.equal(findUnbalancedTemplateTags('{{ name }'), 'unclosed {{');
});

test('renderTemplate 支持 for 与 forloop', () => {
  const tpl = '{% for item in roles %}{{ forloop.index }}.{{ item.name }};{% else %}empty{% endfor %}';
  assert.equal(renderTemplate(tpl, { roles: [{ name: 'A' }, { name: 'B' }] }, { type: 'text' }), '1.A;2.B;');
  assert.equal(renderTemplate(tpl, { roles: [] }, { type: 'text' }), 'empty');
});

test('renderTemplate html 转义、raw 原样、text 不转义', () => {
  const data = { name: '<b>Tom</b>', html: '<i>hi</i>', isVip: true };
  assert.equal(renderTemplate('{{ name }}|{{ html | raw }}', data), '&lt;b&gt;Tom&lt;/b&gt;|<i>hi</i>');
  assert.equal(renderTemplate('{{ name }}{% if isVip %} VIP{% endif %}', data, { type: 'text' }), '<b>Tom</b> VIP');
});

test('textToHtml / htmlToText 往返', () => {
  const text = '您好 {{ name }}：\n\n面试时间 {% if time != blank %}{{ time }}{% else %}待定{% endif %}\na < b & c';
  const html = textToHtml(text);
  assert.equal(html, '<p>您好 {{ name }}：</p><p>&nbsp;</p><p>面试时间 {% if time != blank %}{{ time }}{% else %}待定{% endif %}</p><p>a &lt; b &amp; c</p>');
  assert.equal(htmlToText(html), text);
  assert.equal(htmlToText('<p>a<br>b</p>\n<p>c</p>'), 'a\nb\nc');
  assert.equal(textToHtml(''), '');
  assert.equal(htmlToText(''), '');
});

test('renderTemplate 重复渲染同一模版结果稳定，html / text 缓存互不干扰', () => {
  const tpl = '<p>{{ name }}</p>';
  assert.equal(renderTemplate(tpl, { name: '<b>' }), '<p>&lt;b&gt;</p>');
  assert.equal(renderTemplate(tpl, { name: 'Tom' }), '<p>Tom</p>');
  assert.equal(renderTemplate(tpl, { name: '<b>' }, { type: 'text' }), '<p><b></p>');
  assert.equal(renderTemplate(tpl, { name: '<i>' }), '<p>&lt;i&gt;</p>');
  for (let i = 0; i < 600; i++) {
    assert.equal(renderTemplate(`{{ v }}-${i}`, { v: i }, { type: 'text' }), `${i}-${i}`);
  }
  assert.equal(renderTemplate(tpl, { name: 'Ann' }), '<p>Ann</p>');
});

test('htmlToText 处理完整 HTML 邮件文档', () => {
  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <title>欢迎</title>
    <style>p { color: red; }</style>
  </head>
  <body>
    <!-- 页头 -->
    <div class="wrap">
      <h1>你好，Alice</h1>
      <p>
        欢迎加入 <strong>Leapin</strong>，
        请查收。
      </p>
      <table><tr><td>账号</td></tr><tr><td>alice@example.com</td></tr></table>
    </div>
    <script>alert(1)</script>
  </body>
</html>`;
  assert.equal(htmlToText(html), '你好，Alice\n欢迎加入 Leapin， 请查收。\n账号\nalice@example.com');
  assert.equal(htmlToText('<div><p>a</p><p>&nbsp;</p><p>b<br>c</p></div>'), 'a\n\nb\nc');
  assert.equal(htmlToText('a<strong>b</strong>'), 'ab');
});
