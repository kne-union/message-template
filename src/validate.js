import { Liquid, Tokenizer, TokenKind } from 'liquidjs';
import { VARIABLE_PATH_SOURCE } from './constants';
import { parseConditionExpression } from './condition';
import { parseForExpression } from './loop';

const TAG_PAIRS = [
  ['{{', '}}'],
  ['{%', '%}']
];

/** 还原常见 HTML 实体（含数字形式）；先 amp 再其它，避免二次破坏 */
const decodeBasicHtmlEntities = text =>
  String(text ?? '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#x0*3[cC];/g, '<')
    .replace(/&#x0*3[eE];/g, '>')
    .replace(/&#0*60;/g, '<')
    .replace(/&#0*62;/g, '>');

/**
 * 还原 Liquid 标签内被 HTML 序列化成的实体（如 innerHTML 把 > 编成 &gt;）
 * 只处理 {{ }} / {% %} 内部，不动标签外的 HTML。
 * liquidjs 会把 `{% if a &gt; 1 %}` 误解析成 filter 并抛 expected "|" before filter。
 */
export const decodeLiquidTagEntities = html =>
  String(html ?? '').replace(/(\{\{|\{%)([\s\S]*?)(\}\}|%\})/g, (full, open, body, close) => {
    if ((open === '{{' && close !== '}}') || (open === '{%' && close !== '%}')) {
      return full;
    }
    return `${open}${decodeBasicHtmlEntities(body)}${close}`;
  });

/**
 * 扫描 {{ }} / {% %} 是否配对
 * @returns {string|null} 错误信息；合法则 null
 */
export const findUnbalancedTemplateTags = text => {
  const source = decodeLiquidTagEntities(text);
  let open = null;
  let index = 0;

  while (index < source.length) {
    const opening = TAG_PAIRS.find(([start]) => source.startsWith(start, index));
    if (opening) {
      if (open) {
        return `unclosed ${open[0]}`;
      }
      open = opening;
      index += 2;
      continue;
    }
    const closing = TAG_PAIRS.find(([, end]) => source.startsWith(end, index));
    if (closing) {
      if (!open) {
        return `unmatched ${closing[1]}`;
      }
      if (open !== closing) {
        return `unclosed ${open[0]}`;
      }
      open = null;
      index += 2;
      continue;
    }
    index += 1;
  }

  if (open) {
    return `unclosed ${open[0]}`;
  }
  return null;
};

const OUTPUT_CONTENT_RE = new RegExp(`^\\s*${VARIABLE_PATH_SOURCE}\\s*(?:\\|\\s*raw\\s*)?$`);

const isConditionBlockMarkerToken = token => token.kind === TokenKind.Tag && token.name === '#' && String(token.args).trim() === 'ck-layout:block';

const isLoopBlockMarkerToken = token => token.kind === TokenKind.Tag && token.name === '#' && String(token.args).trim() === 'ck-layout:loop-block';

/** 按白名单逐个检查顶层 token；返回错误信息或 null */
const findDisallowedToken = source => {
  const tokens = new Tokenizer(source).readTopLevelTokens();

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.kind === TokenKind.HTML) {
      continue;
    }
    const text = token.getText();
    if (token.trimLeft || token.trimRight) {
      return `whitespace control is not allowed: ${text}`;
    }
    if (token.kind === TokenKind.Output) {
      if (!OUTPUT_CONTENT_RE.test(token.content)) {
        return `output not allowed: ${text}`;
      }
      continue;
    }
    if (token.kind !== TokenKind.Tag) {
      return `syntax not allowed: ${text}`;
    }
    if (isConditionBlockMarkerToken(token)) {
      const next = tokens[i + 1];
      if (!next || next.kind !== TokenKind.Tag || next.name !== 'if') {
        return `${text} must be followed by {% if %}`;
      }
      continue;
    }
    if (isLoopBlockMarkerToken(token)) {
      const next = tokens[i + 1];
      if (!next || next.kind !== TokenKind.Tag || next.name !== 'for') {
        return `${text} must be followed by {% for %}`;
      }
      continue;
    }
    if (token.name === 'if') {
      if (!parseConditionExpression(token.args)) {
        return `condition not allowed: ${text}`;
      }
      continue;
    }
    if (token.name === 'for') {
      if (!parseForExpression(token.args)) {
        return `for not allowed: ${text}`;
      }
      continue;
    }
    if ((token.name === 'else' || token.name === 'endif' || token.name === 'endfor') && !String(token.args).trim()) {
      continue;
    }
    return `tag not allowed: ${text}`;
  }
  return null;
};

let liquidEngine = null;
const getLiquidEngine = () => {
  if (!liquidEngine) {
    liquidEngine = new Liquid({ outputEscape: 'escape', strictFilters: true });
  }
  return liquidEngine;
};

/**
 * 校验模版：标签配对 + 语法白名单（{{ path }} / {{ path | raw }} / {% if %} / {% for %} / {% else %} / {% endif %} / {% endfor %} / forloop 输出）+ liquidjs 解析
 * @returns {{ ok: boolean, error?: string }}
 */
export const validateTemplateHtml = html => {
  const source = decodeLiquidTagEntities(html);
  const unbalanced = findUnbalancedTemplateTags(source);
  if (unbalanced) {
    return { ok: false, error: unbalanced };
  }

  try {
    const disallowed = findDisallowedToken(source);
    if (disallowed) {
      return { ok: false, error: disallowed };
    }
    getLiquidEngine().parse(source);
  } catch (error) {
    return { ok: false, error: error?.message || String(error) };
  }

  return { ok: true };
};
