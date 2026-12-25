<script lang="ts">
  import Badge from '@tamacat/svelte-ui/Badge.svelte';
  import Icon from '@tamacat/svelte-ui/Icon.svelte';
  import SeverityBadge from './SeverityBadge.svelte';
  import { date, displayName, is, severityLabel, severityRank, updateLabel, updateTone } from './format';
  import { t } from './i18n';
  import type { Row, UpdateKind } from './types';

  let { rows, selectedId, onSelect }: { rows: Row[]; selectedId: string | null; onSelect: (id: string) => void } =
    $props();

  type SortKey = 'name' | 'version' | 'minor' | 'update' | 'vulns' | 'eol' | 'lastRelease';
  let sortKey = $state<SortKey>('vulns');
  let ascending = $state(false);

  const UPDATE_RANK: Record<UpdateKind, number> = { major: 4, minor: 3, patch: 2, unknown: 1, none: 0 };

  function sortValue(r: Row, key: SortKey): string | number {
    switch (key) {
      case 'name':
        return displayName(r.component).toLowerCase();
      case 'version':
        return r.component.version ?? '';
      case 'minor':
        return hasMinorUpdate(r) ? 1 : r.result?.version ? 0 : -1;
      case 'update':
        return r.result?.version ? UPDATE_RANK[r.result.version.updateKind] : -1;
      case 'vulns':
        return (
          (is.malicious(r) ? 1_000_000 : 0) +
          (is.exploited(r) ? 100_000 : 0) +
          severityRank(r.maxSeverity) * 10_000 +
          (r.result?.vulnerabilities.length ?? 0)
        );
      case 'eol':
        return r.result?.eol?.status === 'eol' ? 2 : r.result?.eol ? 1 : 0;
      case 'lastRelease':
        return r.result?.version?.lastReleaseAt ?? '';
    }
  }

  const hasMinorUpdate = (r: Row) => {
    const m = r.result?.version?.latestInMinor;
    return !!m && m !== r.component.version;
  };

  const sorted = $derived(
    [...rows].sort((a, b) => {
      const x = sortValue(a, sortKey);
      const y = sortValue(b, sortKey);
      const ord = x < y ? -1 : x > y ? 1 : 0;
      return (ascending ? ord : -ord) || displayName(a.component).localeCompare(displayName(b.component));
    }),
  );

  function sortBy(key: SortKey) {
    if (sortKey === key) ascending = !ascending;
    else {
      sortKey = key;
      ascending = key === 'name' || key === 'version';
    }
  }

  const columns = $derived<{ key: SortKey; label: string }[]>([
    { key: 'name', label: t('col.name') },
    { key: 'version', label: t('common.current') },
    { key: 'minor', label: t('col.latestInSeries') },
    { key: 'update', label: t('col.latestOverall') },
    { key: 'vulns', label: t('col.vulns') },
    { key: 'eol', label: t('col.support') },
    { key: 'lastRelease', label: t('col.lastRelease') },
  ]);

  function onKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = sorted.findIndex((r) => r.component.id === selectedId);
    const next = sorted[Math.min(sorted.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) onSelect(next.component.id);
  }
</script>

<div class="table-wrap" tabindex="0" role="grid" aria-label={t('table.label')} onkeydown={onKey}>
  <table>
    <thead>
      <tr>
        {#each columns as col}
          <th aria-sort={sortKey === col.key ? (ascending ? 'ascending' : 'descending') : undefined}>
            <button class="ghost th" onclick={() => sortBy(col.key)}>
              {col.label}{#if sortKey === col.key}<Icon name={ascending ? 'up' : 'down'} />{/if}
            </button>
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each sorted as r (r.component.id)}
        {@const c = r.component}
        {@const v = r.result?.version}
        {@const eol = r.result?.eol}
        <tr class:selected={c.id === selectedId} onclick={() => onSelect(c.id)}>
          <td class="name">
            <span class="eco">{c.ecosystem}</span>
            <span title={c.purl ?? ''}>{c.group ? `${c.group}:` : ''}<b>{c.name}</b></span>
            {#if c.direct === false}<Badge>{t('table.transitive')}</Badge>{/if}
            {#if c.scope && !['compile', 'required'].includes(c.scope)}<Badge>{c.scope}</Badge>{/if}
          </td>
          <td class="mono">{c.version ?? '—'}</td>
          <td>
            {#if v}
              {#if hasMinorUpdate(r)}
                <span class="mono">{v.latestInMinor}</span>
              {:else if v.latestInMinor}
                <span class="ok">{t('common.latest')}</span>
              {/if}
            {/if}
          </td>
          <td>
            {#if v}
              {#if v.updateKind === 'none'}
                <span class="ok">{t('common.latest')}</span>
              {:else}
                <span class="mono">{v.latest ?? '—'}</span>
                <Badge tone={updateTone(v.updateKind)}>{updateLabel(v.updateKind)}</Badge>
              {/if}
              {#if v.deprecated}<span title={v.deprecated}><Badge tone="bad">{t('cards.deprecated')}</Badge></span>{/if}
            {:else if r.result?.errors.length}
              <span class="muted" title={r.result.errors.join('\n')}>{t('cards.notFound')}</span>
            {/if}
          </td>
          <td>
            {#if r.maxSeverity}
              {#if is.malicious(r)}<SeverityBadge severity="critical" title={t('table.maliciousTitle')}>MAL</SeverityBadge>{/if}
              {#if is.exploited(r)}<SeverityBadge severity="critical" title={t('table.kevTitle')}>KEV</SeverityBadge>{/if}
              <SeverityBadge severity={r.maxSeverity}>{severityLabel(r.maxSeverity)}</SeverityBadge>
              <span class="muted">{t('common.count', { n: r.result?.vulnerabilities.length ?? 0 })}</span>
            {:else if r.result}
              <span class="ok">{t('common.none')}</span>
            {/if}
          </td>
          <td>
            {#if eol}
              {#if eol.status === 'eol'}
                <Badge tone="bad">EOL {date(eol.eolFrom)}</Badge>
              {:else if eol.status === 'supported'}
                <span class="ok">{t('common.supported')}</span>
              {:else}
                <span class="muted">{t('common.unknown')}</span>
              {/if}
            {/if}
          </td>
          <td class:warn={v?.stale}>{date(v?.lastReleaseAt)}</td>
        </tr>
      {:else}
        <tr><td colspan="7" class="muted center">{t('table.empty')}</td></tr>
      {/each}
    </tbody>
  </table>
</div>
