const { wrapForEvaluate, findForMatches, formatForBadge, parseForExpression, renderTemplate, validateTemplateHtml } = _MessageTemplate;
const { Card, Flex, Typography } = antd;

const liquid = wrapForEvaluate({
  item: 'item',
  collection: 'roles',
  thenHtml: '{{ forloop.index }}. {{ item.name }}（{{ item.score }}）\n',
  hasElse: true,
  elseHtml: '暂无岗位\n'
});

const data = {
  roles: [
    { name: '前端工程师', score: 92 },
    { name: '产品经理', score: 88 }
  ]
};

const checked = validateTemplateHtml(liquid);
const output = checked.ok ? renderTemplate(liquid, data, { type: 'text' }) : checked.error;
const matches = findForMatches(liquid);

const LoopExample = () => (
  <Flex vertical gap={12}>
    <Typography.Text>badge：{formatForBadge({ item: 'item', collection: 'roles' }, [{ name: 'roles', label: '岗位列表' }])}</Typography.Text>
    <Typography.Text type="secondary">parse：{JSON.stringify(parseForExpression('item in roles'))}</Typography.Text>
    <Card size="small" title="Liquid">
      <pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{liquid}</pre>
    </Card>
    <Card size="small" title="渲染结果">
      <pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{output}</pre>
    </Card>
    <Typography.Text type="secondary">
      findForMatches：{matches.length} 处；hasElse={String(matches[0]?.hasElse)}
    </Typography.Text>
  </Flex>
);

render(<LoopExample />);
