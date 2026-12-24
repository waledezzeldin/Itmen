import React, { useState } from 'react';
import { MessageSquareText, Lock, Send, Trash2 } from 'lucide-react';
import type {
  DoctorNote,
  DoctorNoteCategory,
  DoctorRole,
  Locale,
} from '../shared/types';
import {
  DOCTOR_NOTE_CATEGORIES,
  getDoctorRoleLabel,
} from '../shared/careTeam';
import { createDoctorNote, deleteDoctorNote } from '../lib/repository';
import { Button, Card } from './ui';

function formatNoteTime(ts: unknown, locale: Locale): string {
  if (!ts) return '';
  try {
    const ms =
      typeof ts === 'object' && ts !== null && 'toMillis' in ts
        ? (ts as { toMillis: () => number }).toMillis()
        : typeof ts === 'string'
        ? Date.parse(ts)
        : 0;
    if (!ms || Number.isNaN(ms)) return '';
    return new Date(ms).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function DoctorTeamNotesPanel({
  locale,
  subjectUid,
  doctorUid,
  doctorName,
  doctorRole,
  notes,
  onChanged,
}: {
  locale: Locale;
  subjectUid: string;
  doctorUid: string;
  doctorName: string;
  doctorRole: DoctorRole;
  notes: DoctorNote[];
  onChanged: () => Promise<void>;
}) {
  const [category, setCategory] = useState<DoctorNoteCategory>('general');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSaving(true);
    setErrorMsg('');
    try {
      await createDoctorNote({
        subjectUid,
        authorUid: doctorUid,
        authorName: doctorName,
        authorRole: doctorRole,
        category,
        text,
      });
      setText('');
      await onChanged();
    } catch {
      setErrorMsg(
        locale === 'ar'
          ? 'تعذر حفظ الملاحظة، حاول مرة أخرى.'
          : 'Could not save the note. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (noteId: string) => {
    setDeletingId(noteId);
    try {
      await deleteDoctorNote(subjectUid, noteId);
      await onChanged();
    } finally {
      setDeletingId(null);
    }
  };

  const getCategoryLabel = (id: DoctorNoteCategory) => {
    const found = DOCTOR_NOTE_CATEGORIES.find((c) => c.id === id);
    if (!found) return id;
    return locale === 'ar' ? found.ar : found.en;
  };

  return (
    <div className="space-y-5">
      <Card className="space-y-3 border-[var(--primary)]/30">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <h2 className="text-base font-bold flex items-center gap-2">
              <MessageSquareText className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
              <span>
                {locale === 'ar' ? 'ملاحظات فريق الأطباء' : 'Care-Team Doctor Notes'}
              </span>
            </h2>
            <p className="text-xs text-[var(--mute)] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span>
                {locale === 'ar'
                  ? 'خاصة بفريق الأطباء والمعالجين المتابعين لهذا المريض فقط — لا تظهر للمريض أو الأسرة.'
                  : 'Private to active doctors and therapists linked to this patient — never shown to the patient or family.'}
              </span>
            </p>
          </div>
          <span className="text-xs font-medium text-[var(--primary)] bg-[var(--primary-soft)] px-2.5 py-1 rounded-[8px]">
            {getDoctorRoleLabel(doctorRole, locale)}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 pt-1">
          <div className="flex flex-wrap gap-2">
            {DOCTOR_NOTE_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`px-3 py-1.5 rounded-[10px] text-xs font-medium cursor-pointer border transition-colors ${
                  category === c.id
                    ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]'
                    : 'bg-[var(--bg)] text-[var(--ink-2)] border-[var(--line)] hover:border-[var(--primary)]/40'
                }`}
              >
                {locale === 'ar' ? c.ar : c.en}
              </button>
            ))}
          </div>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={2000}
            rows={3}
            placeholder={
              locale === 'ar'
                ? 'اكتب ملاحظة مهنية لباقي الأطباء أو المعالجين (مثلاً: تطورات الجلسة، استجابة للجرعة، توصية متابعة)...'
                : 'Write a clinical handover note for other doctors/therapists on this care team...'
            }
            className="w-full p-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm resize-y min-h-[92px]"
          />

          {errorMsg && <p className="text-xs text-[var(--danger)]">{errorMsg}</p>}

          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-[var(--mute)] tabular-nums">
              {text.length}/2000
            </span>
            <Button type="submit" variant="primary" disabled={saving || !text.trim()}>
              <Send className="w-4 h-4" strokeWidth={1.75} />
              <span>
                {saving
                  ? locale === 'ar'
                    ? 'جاري الحفظ…'
                    : 'Saving…'
                  : locale === 'ar'
                  ? 'إرسال للفريق'
                  : 'Post to Care Team'}
              </span>
            </Button>
          </div>
        </form>
      </Card>

      {notes.length === 0 ? (
        <Card className="text-sm text-[var(--mute)] py-8 text-center">
          {locale === 'ar'
            ? 'لا توجد ملاحظات متبادلة بين الأطباء لهذا المريض حتى الآن.'
            : 'No care-team notes for this patient yet.'}
        </Card>
      ) : (
        <div className="space-y-3">
          {notes.map((n) => (
            <Card key={n.id} className="space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-sm text-[var(--ink)]">
                    {locale === 'ar' ? `د. ${n.authorName}` : `Dr. ${n.authorName}`}
                  </span>
                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--primary-soft)] text-[var(--primary)] font-medium">
                    {getDoctorRoleLabel(n.authorRole, locale)}
                  </span>
                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--bg)] border border-[var(--line)] text-[var(--ink-2)]">
                    {getCategoryLabel(n.category)}
                  </span>
                  <span className="text-[var(--mute)] tabular-nums">
                    {formatNoteTime(n.createdAt, locale)}
                  </span>
                </div>

                {n.authorUid === doctorUid && (
                  <button
                    type="button"
                    disabled={deletingId === n.id}
                    onClick={() => handleDelete(n.id)}
                    className="text-[var(--mute)] hover:text-[var(--danger)] p-1 rounded-[8px] cursor-pointer disabled:opacity-50"
                    title={locale === 'ar' ? 'حذف الملاحظة' : 'Delete note'}
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                )}
              </div>

              <p className="text-sm text-[var(--ink)] whitespace-pre-wrap leading-relaxed">
                {n.text}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
