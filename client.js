/**
 * Browser half of the Claude Code preset configuration page.
 *
 * Registers the bundle's own configuration section on the Plugins page
 * (`plugins.bundle.config`, keyed by the package name) and a matching Settings
 * section. The Host half (`./config-route.js`) serves `/dsh-claude-preset/config`,
 * which reads and writes `$DSH_HOME/claude-code-preset.json`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-claude-preset',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useRef, useState } = React;

    const PACKAGE_NAME = 'dsh-claude-preset';
    const SETTINGS_SECTION_ID = 'claude-code-preset';
    const NS = 'claudeCodePreset';
    const ROUTE = '/dsh-claude-preset/config';
    const MODE_LABEL_KEYS = {
      claude: 'modeClaude',
      weave: 'modeWeave',
      basic: 'modeBasic',
      off: 'modeOff',
    };
    const MODE_HINT_KEYS = {
      claude: 'hintClaude',
      weave: 'hintWeave',
      basic: 'hintBasic',
      off: 'hintOff',
    };
    const MODES = ['claude', 'weave', 'basic', 'off'];

    const zh = {
      nav: 'Claude Code 预设',
      title: '上下文压缩',
      description: '选择 Claude Code 预设使用的上下文压缩方式。',
      modeLabel: '压缩模式',
      modeClaude: 'Claude Code 9 段式（默认）',
      modeWeave: 'dsh-compaction-weave',
      modeBasic: 'DSH 原生基础压缩',
      modeOff: '关闭内置压缩（off）',
      hintClaude: '使用 Claude Code 的 9 段式结构化摘要，自动剥离 <analysis> 草稿。',
      hintWeave: '把压缩与 /compact 交给 dsh-compaction-weave 接管（需已安装该插件）。',
      hintBasic: '使用 DSH 原生的 BasicCompactionEngine。',
      hintOff: '关闭预设内置的压缩分组（含 tool-result-pruner 与 /compact），适合搭配 billion-context 等外部压缩插件。',
      save: '保存',
      reset: '恢复默认',
      saving: '正在保存…',
      loading: '正在读取配置…',
      saved: '已保存。',
      resetDone: '已恢复默认。',
      envWarningTitle: '环境变量覆盖',
      envWarning: '以下环境变量正在覆盖此设置，移除前本页保存的文件值不会生效：',
      effective: '当前生效',
      source: '来源',
      filePath: '配置文件',
      fileMissing: '尚未创建，保存后会生成。',
      restartHint: '压缩分组与 /compact 命令的切换在重启 DSH 后生效；其他模式在新建会话后生效。',
      resetHint: '恢复默认会从 claude-code-preset.json 删除 compaction 与 disableCompaction 覆盖项。',
      loadFailed: '读取配置失败：',
      saveFailed: '保存失败：',
      retry: '重试',
      summaryPrefix: '上下文压缩：',
    };
    const en = {
      nav: 'Claude Code preset',
      title: 'Context compaction',
      description: 'Choose how the Claude Code presets compact context.',
      modeLabel: 'Compaction mode',
      modeClaude: 'Claude Code 9-section (default)',
      modeWeave: 'dsh-compaction-weave',
      modeBasic: 'DSH basic compaction',
      modeOff: 'Off (built-in compaction disabled)',
      hintClaude: 'Uses Claude Code\'s 9-section structured summary and strips the <analysis> draft.',
      hintWeave: 'Delegates compaction and /compact to dsh-compaction-weave (that plugin must be installed).',
      hintBasic: 'Uses DSH\'s native BasicCompactionEngine.',
      hintOff: 'Disables the preset\'s compaction group (including tool-result-pruner and /compact); pairs with external compaction plugins such as billion-context.',
      save: 'Save',
      reset: 'Reset to default',
      saving: 'Saving…',
      loading: 'Loading configuration…',
      saved: 'Saved.',
      resetDone: 'Reset to default.',
      envWarningTitle: 'Environment override',
      envWarning: 'These environment variables override this setting; the file value saved here has no effect until they are removed:',
      effective: 'Effective',
      source: 'Source',
      filePath: 'Config file',
      fileMissing: 'Not created yet; saving creates it.',
      restartHint: 'Switching the compaction group and /compact command takes effect after restarting DSH; other modes take effect for new sessions.',
      resetHint: 'Reset removes the compaction and disableCompaction overrides from claude-code-preset.json.',
      loadFailed: 'Failed to load configuration: ',
      saveFailed: 'Failed to save: ',
      retry: 'Retry',
      summaryPrefix: 'Context compaction: ',
    };

    const colors = {
      label: 'var(--dsw-alias-label-primary)',
      secondary: 'var(--dsw-alias-label-secondary)',
      tertiary: 'var(--dsw-alias-label-tertiary)',
      border: 'var(--dsw-alias-border-l2)',
      bg: 'var(--dsw-alias-bg-layer-1)',
      primaryFill: 'var(--dsw-alias-button-primary-fill)',
      primaryHover: 'var(--dsw-alias-button-primary-hover)',
      primaryLabel: 'var(--dsw-alias-label-primary-foreground)',
      hover: 'var(--dsw-alias-interactive-bg-hover)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      error: 'var(--dsw-alias-state-error-primary)',
      success: 'var(--dsw-alias-state-success-primary)',
    };

    function errorMessage(body, status) {
      if (body && typeof body.error === 'string' && body.error) return body.error;
      return 'HTTP ' + status;
    }

    function ConfigPage(props) {
      const t = props.t ?? ((key) => en[key] ?? key);
      const alive = useRef(true);
      const [data, setData] = useState(null);
      const [mode, setMode] = useState('claude');
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      const [notice, setNotice] = useState(null);

      const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
          const res = await fetch(ROUTE, {
            method: 'GET',
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
          });
          const body = await res.json().catch(() => null);
          if (!res.ok) throw new Error(errorMessage(body, res.status));
          if (!alive.current) return;
          setData(body);
          setMode(body?.effective?.compaction ?? 'claude');
        } catch (err) {
          if (alive.current) setError(err instanceof Error ? err.message : String(err));
        } finally {
          if (alive.current) setLoading(false);
        }
      }, []);

      useEffect(() => {
        alive.current = true;
        void load();
        return () => { alive.current = false; };
      }, [load]);

      const send = useCallback(async (method, payload, successKey) => {
        setBusy(true);
        setError(null);
        setNotice(null);
        try {
          const init = {
            method,
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
          };
          if (payload !== undefined) {
            init.headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(payload);
          }
          const res = await fetch(ROUTE, init);
          const body = await res.json().catch(() => null);
          if (!res.ok) throw new Error(errorMessage(body, res.status));
          if (!alive.current) return;
          setData(body);
          setMode(body?.effective?.compaction ?? 'claude');
          setNotice({ kind: 'ok', text: t(successKey) });
        } catch (err) {
          if (alive.current) setError(err instanceof Error ? err.message : String(err));
        } finally {
          if (alive.current) setBusy(false);
        }
      }, [t]);

      const summaryMode = data?.effective?.compaction ?? mode;
      if (props.view === 'summary') {
        return h('span', { style: { color: colors.secondary, fontSize: 13 } },
          t('summaryPrefix') + t(MODE_LABEL_KEYS[summaryMode] ?? 'modeClaude'));
      }

      const cardStyle = {
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: 14,
        border: '1px solid ' + colors.border,
        borderRadius: 10,
        background: colors.bg,
        color: colors.label,
        fontSize: 13,
        lineHeight: 1.5,
        maxWidth: 680,
      };
      const labelStyle = { fontWeight: 600, color: colors.label };
      const mutedStyle = { color: colors.secondary };
      const monoStyle = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12, color: colors.tertiary, wordBreak: 'break-all' };
      const buttonBase = {
        height: 32,
        padding: '0 14px',
        borderRadius: 8,
        fontSize: 13,
        lineHeight: '20px',
        cursor: busy ? 'not-allowed' : 'pointer',
        opacity: busy ? 0.55 : 1,
        border: '1px solid ' + colors.border,
        background: 'transparent',
        color: colors.label,
      };
      const primaryButton = { ...buttonBase, border: '1px solid transparent', background: colors.primaryFill, color: colors.primaryLabel };

      const envNames = Array.isArray(data?.envOverride?.names) ? data.envOverride.names : [];
      const effective = data?.effective ?? { compaction: mode, source: 'default' };
      const file = data?.file ?? {};

      const children = [
        h('div', { key: 'head', style: { display: 'flex', flexDirection: 'column', gap: 2 } },
          h('div', { style: { fontSize: 14, fontWeight: 600, color: colors.label } }, t('title')),
          h('div', { style: mutedStyle }, t('description'))),
      ];

      if (loading && data === null) {
        children.push(h('div', { key: 'loading', style: mutedStyle }, t('loading')));
      } else if (error && data === null) {
        children.push(h('div', { key: 'load-error', style: { color: colors.error } },
          t('loadFailed') + error,
          ' ', h('button', { type: 'button', style: { ...buttonBase, height: 24, padding: '0 8px' }, onClick: () => void load() }, t('retry'))));
      } else {
        const options = MODES.map((value) => h('option', { key: value, value }, t(MODE_LABEL_KEYS[value])));
        children.push(h('label', { key: 'mode', style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('span', { style: labelStyle }, t('modeLabel')),
          h('select', {
            value: mode,
            disabled: busy,
            onChange: (event) => { setMode(event.target.value); setNotice(null); setError(null); },
            style: {
              height: 34,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid ' + colors.border,
              background: colors.bg,
              color: colors.label,
              font: 'inherit',
              fontSize: 13,
            },
          }, options),
          h('span', { style: { ...mutedStyle, fontSize: 12 } }, t(MODE_HINT_KEYS[mode] ?? 'hintClaude'))));
        children.push(h('div', { key: 'actions', style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('button', {
            type: 'button',
            disabled: busy,
            style: primaryButton,
            onClick: () => void send('PUT', { compaction: mode }, 'saved'),
          }, busy ? t('saving') : t('save')),
          h('button', {
            type: 'button',
            disabled: busy,
            style: buttonBase,
            onClick: () => void send('DELETE', undefined, 'resetDone'),
          }, t('reset')),
          notice ? h('span', { style: { color: colors.success, fontSize: 12 } }, notice.text) : null,
          error ? h('span', { style: { color: colors.error, fontSize: 12 } }, t('saveFailed') + error) : null));
        children.push(h('div', { key: 'effective', style: { display: 'flex', gap: 6, flexWrap: 'wrap', color: colors.secondary, fontSize: 12 } },
          h('span', null, t('effective') + ': ' + t(MODE_LABEL_KEYS[effective.compaction] ?? 'modeClaude')),
          h('span', { style: { color: colors.tertiary } }, '· ' + t('source') + ': ' + effective.source)));
        children.push(h('div', { key: 'file', style: { display: 'flex', flexDirection: 'column', gap: 2 } },
          h('span', { style: { color: colors.secondary, fontSize: 12 } }, t('filePath')),
          h('span', { style: monoStyle }, file.path ?? '~/.dsh/claude-code-preset.json'),
          file.exists === false ? h('span', { style: { color: colors.tertiary, fontSize: 12 } }, t('fileMissing')) : null,
          file.error ? h('span', { style: { color: colors.error, fontSize: 12 } }, file.error) : null));
        if (envNames.length > 0) {
          children.push(h('div', { key: 'env', style: { borderTop: '1px solid ' + colors.border, paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 4 } },
            h('span', { style: { color: colors.warn, fontWeight: 600, fontSize: 12 } }, t('envWarningTitle')),
            h('span', { style: { color: colors.secondary, fontSize: 12 } }, t('envWarning')),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              envNames.map((name) => h('code', { key: name, style: { ...monoStyle, color: colors.warn, background: 'transparent' } }, name)))));
        }
        children.push(h('div', { key: 'hints', style: { color: colors.tertiary, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 2 } },
          h('span', null, t('restartHint')),
          h('span', null, t('resetHint'))));
      }

      return h('section', { style: cardStyle, 'data-claude-code-preset-config': '' }, children);
    }

    function resolveTranslator(ctx) {
      try {
        if (typeof ctx.locale?.bind === 'function') return ctx.locale.bind(NS);
      } catch { /* fall through */ }
      return (key) => en[key] ?? key;
    }

    const inject = ['slots', 'locale'];

    function apply(ctx) {
      ctx.effect(() => {
        const disposers = [];
        for (const [lang, dict] of [['zh', zh], ['en', en]]) {
          try {
            const off = ctx.locale.register(NS, lang, dict);
            if (typeof off === 'function') disposers.push(off);
          } catch { /* a host without dictionaries still renders via the fallback */ }
        }
        return () => {
          for (const off of disposers) { try { off(); } catch { /* ignore */ } }
        };
      }, 'dsh-claude-preset: dictionaries');

      const t = resolveTranslator(ctx);
      const props = () => ({ t });

      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: PACKAGE_NAME,
        locale: NS,
        inject: props,
      }, ConfigPage));

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: SETTINGS_SECTION_ID,
        order: 60,
        label: () => t('nav'),
        locale: NS,
        inject: props,
      }, ConfigPage));
    }

    return { inject, apply };
  },
});
