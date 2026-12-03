import { LAYOUT_BLOCK, LAYOUT_INLINE, LOOP_LAYOUT_BLOCK_MARKER, VARIABLE_PATH_RE, VARIABLE_PATH_SOURCE } from './constants';
import { resolveSubjectLabel } from './condition';

const ITEM_SOURCE = '[A-Za-z_]\\w*';
const FOR_ARGS_RE = new RegExp(`^\\s*(${ITEM_SOURCE})\\s+in\\s+(${VARIABLE_PATH_SOURCE})\\s*$`);

/** {% for %} 开始标签（可带循环块级注释前缀） */
export const LIQUID_FOR_OPEN_RE = /(?:\{%\s*#\s*ck-layout:loop-block\s*%\}\s*)?\{%\s*for\s+[\s\S]*?%\}/;

/**
 * 解析 `{% for item in collection %}` 的 args
 * @returns {{ item: string, collection: string } | null}
 */
export const parseForExpression = args => {
  const match = FOR_ARGS_RE.exec(String(args ?? ''));
  if (!match) {
    return null;
  }
  return { item: match[1], collection: match[2] };
};

export const buildForExpression = ({ item, collection } = {}) => {
  const nextItem = String(item ?? '').trim();
  const nextCollection = String(collection ?? '').trim();
  if (!new RegExp(`^${ITEM_SOURCE}$`).test(nextItem) || !VARIABLE_PATH_RE.test(nextCollection)) {
    return '';
  }
  return `${nextItem} in ${nextCollection}`;
};

export const formatForBadge = ({ item, collection } = {}, variables = []) => {
  const nextItem = String(item ?? '').trim() || 'item';
  const collectionLabel = resolveSubjectLabel(collection, variables);
  return `${nextItem} ← ${collectionLabel}`;
};

/**
 * 用 body/else 拼 Liquid for 片段；layout=block 时前置循环专用 marker
 */
export const wrapForEvaluate = ({ item, collection, hasElse, thenHtml, elseHtml, layout } = {}) => {
  const expr = buildForExpression({ item, collection });
  if (!expr) {
    return '';
  }
  const prefix = layout === LAYOUT_BLOCK ? `${LOOP_LAYOUT_BLOCK_MARKER}` : '';
  const body = thenHtml ?? '';
  if (hasElse) {
    return `${prefix}{% for ${expr} %}${body}{% else %}${elseHtml ?? ''}{% endfor %}`;
  }
  return `${prefix}{% for ${expr} %}${body}{% endfor %}`;
};

const findTag = (source, from, names) => {
  const re = /\{\%\s*([a-zA-Z_]\w*)\b([\s\S]*?)\%\}/g;
  re.lastIndex = from;
  let match;
  while ((match = re.exec(source)) !== null) {
    const name = match[1];
    if (names.includes(name)) {
      return { name, index: match.index, end: match.index + match[0].length, args: match[2], raw: match[0] };
    }
  }
  return null;
};

/**
 * 在文本中找出规范形态的 for/else/endfor（白名单外的写法不识别）；嵌套用深度计数
 */
export const findForMatches = text => {
  const source = String(text ?? '');
  if (!source || !/\{\%\s*for\s/.test(source)) {
    return [];
  }

  const results = [];
  const openRe = /(?:\{\%\s*#\s*ck-layout:loop-block\s*\%\}\s*)?\{\%\s*for\s+([\s\S]*?)\s*\%\}/g;
  let openMatch;

  while ((openMatch = openRe.exec(source)) !== null) {
    const parsed = parseForExpression(openMatch[1]);
    if (!parsed) {
      continue;
    }

    const start = openMatch.index;
    const afterOpen = openMatch.index + openMatch[0].length;
    let depth = 1;
    let cursor = afterOpen;
    let elseAt = -1;
    let elseEnd = -1;
    let closeAt = -1;
    let closeEnd = -1;

    while (depth > 0) {
      const next = findTag(source, cursor, ['for', 'else', 'endfor']);
      if (!next) {
        break;
      }
      if (next.name === 'for') {
        depth += 1;
        cursor = next.end;
        continue;
      }
      if (next.name === 'else' && depth === 1 && elseAt === -1 && !String(next.args).trim()) {
        elseAt = next.index;
        elseEnd = next.end;
        cursor = next.end;
        continue;
      }
      if (next.name === 'endfor' && !String(next.args).trim()) {
        depth -= 1;
        if (depth === 0) {
          closeAt = next.index;
          closeEnd = next.end;
          break;
        }
        cursor = next.end;
        continue;
      }
      cursor = next.end;
    }

    if (closeAt === -1) {
      continue;
    }

    const hasElse = elseAt !== -1 && elseAt < closeAt;
    const thenHtml = hasElse ? source.slice(afterOpen, elseAt) : source.slice(afterOpen, closeAt);
    const elseHtml = hasElse ? source.slice(elseEnd, closeAt) : '';
    const end = closeEnd;

    results.push({
      start,
      end,
      raw: source.slice(start, end),
      item: parsed.item,
      collection: parsed.collection,
      hasElse,
      layout: /^\{\%\s*#/.test(openMatch[0]) ? LAYOUT_BLOCK : LAYOUT_INLINE,
      thenHtml,
      elseHtml
    });

    openRe.lastIndex = end;
  }

  return results;
};
