import { Plus, RotateCcw, Search, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, Button, Field, Input, Textarea } from './ui';

type CopyRecord = Record<string, Record<string, string>>;

const KEY_RE = /^[a-zA-Z0-9_.-]{1,60}$/;

function toCopyRecord(raw: Record<string, unknown>): CopyRecord {
  const out: CopyRecord = {};
  for (const [sec, secVal] of Object.entries(raw ?? {})) {
    if (!secVal || typeof secVal !== 'object' || Array.isArray(secVal)) continue;
    const inner: Record<string, string> = {};
    for (const [k, v] of Object.entries(secVal as Record<string, unknown>)) {
      if (typeof v === 'string') inner[k] = v;
      else if (v != null) inner[k] = String(v);
    }
    out[sec] = inner;
  }
  return out;
}

export function CrmCopyEditor({
  value,
  defaultValue,
  writable,
  onChange,
}: {
  value: Record<string, unknown>;
  defaultValue: Record<string, unknown>;
  writable: boolean;
  onChange: (next: Record<string, unknown>) => void;
}) {
  const current = useMemo(() => toCopyRecord(value), [value]);
  const defaults = useMemo(() => toCopyRecord(defaultValue), [defaultValue]);

  const [filter, setFilter] = useState('');
  const [newSectionName, setNewSectionName] = useState('');
  const [sectionError, setSectionError] = useState<string | null>(null);
  const [newKeyBySection, setNewKeyBySection] = useState<Record<string, string>>({});
  const [keyErrorBySection, setKeyErrorBySection] = useState<Record<string, string>>({});

  const allSectionNames = useMemo(() => {
    const names = new Set<string>([...Object.keys(defaults), ...Object.keys(current)]);
    return Array.from(names);
  }, [defaults, current]);

  const missingDefaultsCount = useMemo(() => {
    let missing = 0;
    for (const [sec, keys] of Object.entries(defaults)) {
      for (const k of Object.keys(keys)) {
        if (current[sec]?.[k] === undefined) missing++;
      }
    }
    return missing;
  }, [defaults, current]);

  const filteredSections = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return allSectionNames;
    return allSectionNames.filter((sec) => {
      if (sec.toLowerCase().includes(q)) return true;
      const mergedKeys = new Set([
        ...Object.keys(defaults[sec] ?? {}),
        ...Object.keys(current[sec] ?? {}),
      ]);
      return Array.from(mergedKeys).some((k) => {
        const val = current[sec]?.[k] ?? defaults[sec]?.[k] ?? '';
        return k.toLowerCase().includes(q) || val.toLowerCase().includes(q);
      });
    });
  }, [allSectionNames, filter, defaults, current]);

  const setKeyVal = (section: string, key: string, text: string) => {
    const nextSection = { ...(current[section] ?? {}), [key]: text };
    onChange({ ...current, [section]: nextSection });
  };

  const removeKey = (section: string, key: string) => {
    const nextSection = { ...(current[section] ?? {}) };
    delete nextSection[key];
    onChange({ ...current, [section]: nextSection });
  };

  const addSection = () => {
    const clean = newSectionName.trim();
    if (!KEY_RE.test(clean)) {
      setSectionError('Use 1–60 letters, numbers, dots, underscores, or hyphens (no spaces).');
      return;
    }
    if (allSectionNames.includes(clean)) {
      setSectionError(`Section “${clean}” already exists.`);
      return;
    }
    setSectionError(null);
    setNewSectionName('');
    onChange({ ...current, [clean]: {} });
  };

  const removeSection = (section: string) => {
    const next = { ...current };
    delete next[section];
    onChange(next);
  };

  const addKeyToSection = (section: string) => {
    const raw = (newKeyBySection[section] ?? '').trim();
    if (!KEY_RE.test(raw)) {
      setKeyErrorBySection((p) => ({
        ...p,
        [section]: 'Use 1–60 letters, numbers, dots, underscores, or hyphens.',
      }));
      return;
    }
    const existingKeys = new Set([
      ...Object.keys(defaults[section] ?? {}),
      ...Object.keys(current[section] ?? {}),
    ]);
    if (existingKeys.has(raw)) {
      setKeyErrorBySection((p) => ({ ...p, [section]: `Key “${raw}” already exists.` }));
      return;
    }
    setKeyErrorBySection((p) => {
      const copy = { ...p };
      delete copy[section];
      return copy;
    });
    setNewKeyBySection((p) => ({ ...p, [section]: '' }));
    setKeyVal(section, raw, '');
  };

  const syncAllMissingDefaults = () => {
    const next: CopyRecord = { ...current };
    for (const [sec, keys] of Object.entries(defaults)) {
      next[sec] = { ...(next[sec] ?? {}) };
      for (const [k, defText] of Object.entries(keys)) {
        if (next[sec][k] === undefined) next[sec][k] = defText;
      }
    }
    onChange(next);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar: Search + Sync Defaults + Add Section */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
        <div className="relative min-w-[220px] flex-1">
          <Search
            size={15}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter sections, keys, or copy text…"
            aria-label="Filter CRM copy sections and keys"
            className="pl-9"
          />
        </div>

        {writable && missingDefaultsCount > 0 && (
          <Button type="button" size="sm" variant="secondary" onClick={syncAllMissingDefaults}>
            <Sparkles size={14} aria-hidden="true" /> Sync {missingDefaultsCount} missing default key
            {missingDefaultsCount === 1 ? '' : 's'}
          </Button>
        )}

        {writable && (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Add custom section" error={sectionError ?? undefined}>
              <Input
                value={newSectionName}
                onChange={(e) => {
                  setNewSectionName(e.target.value);
                  if (sectionError) setSectionError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addSection();
                  }
                }}
                placeholder="e.g. examHub"
                className="w-44 font-mono text-xs"
              />
            </Field>
            <Button type="button" size="sm" variant="secondary" onClick={addSection}>
              <Plus size={14} aria-hidden="true" /> Add section
            </Button>
          </div>
        )}
      </div>

      {/* Section Cards */}
      {filteredSections.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
          No CRM copy sections match your filter.
        </p>
      ) : (
        <div className="space-y-4">
          {filteredSections.map((section) => {
            const isDefaultSection = section in defaults;
            const secCurrent = current[section] ?? {};
            const secDefaults = defaults[section] ?? {};
            const keys = Array.from(new Set([...Object.keys(secDefaults), ...Object.keys(secCurrent)]));

            return (
              <section
                key={section}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-700/80">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                      {section}
                    </h3>
                    <Badge tone={isDefaultSection ? 'blue' : 'violet'}>
                      {isDefaultSection ? 'Default section' : 'Custom section'}
                    </Badge>
                    <Badge tone="gray">{keys.length} keys</Badge>
                  </div>
                  {writable && !isDefaultSection && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-rose-700 dark:text-rose-300"
                      onClick={() => removeSection(section)}
                    >
                      <Trash2 size={14} aria-hidden="true" /> Delete section
                    </Button>
                  )}
                </div>

                {keys.length === 0 ? (
                  <p className="text-xs text-slate-500">No keys in this section yet. Add one below.</p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {keys.map((key) => {
                      const savedText = secCurrent[key];
                      const defaultText = secDefaults[key];
                      const isMissingFromSaved = savedText === undefined;
                      const displayVal = savedText ?? defaultText ?? '';
                      const isModifiedFromDefault =
                        defaultText !== undefined && savedText !== undefined && savedText !== defaultText;
                      const isLong = displayVal.length > 68 || displayVal.includes('\n');
                      const isCustomKey = defaultText === undefined;

                      return (
                        <div
                          key={key}
                          className={
                            isLong
                              ? 'space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/50 p-3 md:col-span-2 dark:border-slate-700/70 dark:bg-slate-900/30'
                              : 'space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/50 p-3 dark:border-slate-700/70 dark:bg-slate-900/30'
                          }
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">
                                {key}
                              </span>
                              {isMissingFromSaved && <Badge tone="amber">Unsynced default</Badge>}
                              {isCustomKey && <Badge tone="violet">Custom</Badge>}
                            </div>
                            <div className="flex items-center gap-1">
                              {writable && isModifiedFromDefault && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="min-h-8 px-2 text-xs"
                                  onClick={() => setKeyVal(section, key, defaultText)}
                                >
                                  <RotateCcw size={12} aria-hidden="true" /> Reset
                                </Button>
                              )}
                              {writable && isCustomKey && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Remove key ${section}.${key}`}
                                  className="min-h-8 px-2 text-rose-700 dark:text-rose-300"
                                  onClick={() => removeKey(section, key)}
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                </Button>
                              )}
                            </div>
                          </div>

                          {isLong ? (
                            <Textarea
                              rows={2}
                              aria-label={`${section}.${key}`}
                              disabled={!writable}
                              value={displayVal}
                              onChange={(e) => setKeyVal(section, key, e.target.value)}
                            />
                          ) : (
                            <Input
                              aria-label={`${section}.${key}`}
                              disabled={!writable}
                              value={displayVal}
                              onChange={(e) => setKeyVal(section, key, e.target.value)}
                            />
                          )}

                          {defaultText !== undefined && isModifiedFromDefault && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Default: {defaultText}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {writable && (
                  <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-700/70">
                    <Field
                      label={`Add key to ${section}`}
                      error={keyErrorBySection[section]}
                      className="min-w-[180px] flex-1 sm:max-w-xs"
                    >
                      <Input
                        value={newKeyBySection[section] ?? ''}
                        onChange={(e) => {
                          setNewKeyBySection((p) => ({ ...p, [section]: e.target.value }));
                          if (keyErrorBySection[section]) {
                            setKeyErrorBySection((p) => {
                              const next = { ...p };
                              delete next[section];
                              return next;
                            });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addKeyToSection(section);
                          }
                        }}
                        placeholder="e.g. heroBadge"
                        className="font-mono text-xs"
                      />
                    </Field>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => addKeyToSection(section)}
                    >
                      <Plus size={14} aria-hidden="true" /> Add key
                    </Button>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
