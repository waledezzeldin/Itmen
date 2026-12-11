import React, { useEffect, useState } from 'react';
import { ShieldCheck, Building2, Activity, Globe, FileText, Check, X } from 'lucide-react';
import { BUNDLED_SAFETY_CONFIG } from '../shared/safetyConfig';
import { t } from '../shared/i18n';
import { AuditLog, Clinic, CountryCode, DoctorProfile, Locale, PlatformConfig } from '../shared/types';
import {
  createClinic,
  listAllDoctorsForAdmin,
  listAuditLogs,
  listClinics,
  listPlatformConfigs,
  upsertPlatformConfig,
  verifyOrRejectDoctor,
} from '../lib/repository';
import { Button, Card } from '../components/ui';

export function AdminPortal({
  adminUid,
  locale,
  isAdmin,
}: {
  adminUid: string;
  locale: Locale;
  isAdmin: boolean;
}) {
  const [tab, setTab] = useState<'business' | 'verify' | 'config' | 'audit'>('business');
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [configs, setConfigs] = useState<PlatformConfig[]>(Object.values(BUNDLED_SAFETY_CONFIG));
  const [audits, setAudits] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [newClinicName, setNewClinicName] = useState('');
  const [newClinicCountry, setNewClinicCountry] = useState<CountryCode>('EG');

  const loadAll = async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [docs, clns, cfgs, aud] = await Promise.all([
        listAllDoctorsForAdmin(),
        listClinics(),
        listPlatformConfigs(),
        listAuditLogs(),
      ]);
      setDoctors(docs);
      setClinics(clns);
      setConfigs(cfgs);
      setAudits(aud);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <Card className="max-w-lg mx-auto py-10 text-center space-y-2">
        <h2 className="text-xl font-bold">
          {locale === 'ar' ? 'صلاحية الإدارة مطلوبة' : 'Admin Access Required'}
        </h2>
        <p className="text-sm text-[var(--mute)]">
          {locale === 'ar'
            ? 'لوحة الإدارة والتشغيل متاحة فقط لحسابات فريق الإدارة المعتمدين، وبدون أي وصول لمحتوى المرضى الإكلينيكي.'
            : 'The Operations & Business Console is restricted to authorized admin accounts and displays aggregated non-clinical metrics only.'}
        </p>
      </Card>
    );
  }

  const totalMrr = clinics.reduce((sum, c) => sum + c.mrrUsd, 0);
  const totalUsers = clinics.reduce((sum, c) => sum + c.activeUsersCount, 0);
  const verifiedDoctorsCount = doctors.filter((d) => d.status === 'verified').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t(locale, 'A1_title')}</h1>
          <p className="text-xs text-[var(--mute)]">
            {locale === 'ar'
              ? 'أرقام مجمّعة بدون أسماء مرضى أو محتوى إكلينيكي (امتثال الخصوصية)'
              : 'Aggregated de-identified metrics only — zero clinical content visibility'}
          </p>
        </div>

        <div className="inline-flex p-1 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] flex-wrap">
          {[
            { id: 'business' as const, label: locale === 'ar' ? 'الأعمال والعيادات' : 'Business & Clinics' },
            { id: 'verify' as const, label: t(locale, 'A2_verifyTab') },
            { id: 'config' as const, label: t(locale, 'A2_configTab') },
            { id: 'audit' as const, label: t(locale, 'A2_auditTab') },
          ].map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setTab(tb.id)}
              className={`px-3.5 py-2 rounded-[8px] text-sm font-medium cursor-pointer whitespace-nowrap ${
                tab === tb.id ? 'bg-[var(--primary)] text-white' : 'text-[var(--ink-2)]'
              }`}
            >
              {tb.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <Card className="py-10 text-center text-[var(--mute)]">{t(locale, 'loading')}</Card>
      ) : (
        <>
          {/* A1 Business & Clinics */}
          {tab === 'business' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <Card>
                  <div className="text-xs text-[var(--mute)]">
                    {locale === 'ar' ? 'العيادات المسجلة' : 'Partner Clinics'}
                  </div>
                  <div className="text-2xl font-bold tabular-nums mt-1">{clinics.length}</div>
                </Card>
                <Card>
                  <div className="text-xs text-[var(--mute)]">
                    {locale === 'ar' ? 'أطباء معتمدون' : 'Verified Doctors'}
                  </div>
                  <div className="text-2xl font-bold tabular-nums mt-1">{verifiedDoctorsCount}</div>
                </Card>
                <Card>
                  <div className="text-xs text-[var(--mute)]">
                    {locale === 'ar' ? 'مستخدمون نشطون' : 'Active Tracked Users'}
                  </div>
                  <div className="text-2xl font-bold tabular-nums mt-1">{totalUsers}</div>
                </Card>
                <Card>
                  <div className="text-xs text-[var(--mute)]">MRR (USD)</div>
                  <div className="text-2xl font-bold tabular-nums mt-1">${totalMrr}</div>
                </Card>
              </div>

              <Card className="space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <h3 className="font-semibold flex items-center gap-2">
                    <Building2 className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                    <span>{locale === 'ar' ? 'إضافة عيادة شريكة' : 'Add Partner Clinic'}</span>
                  </h3>
                  <div className="flex gap-2 flex-wrap">
                    <input
                      type="text"
                      value={newClinicName}
                      onChange={(e) => setNewClinicName(e.target.value)}
                      placeholder={locale === 'ar' ? 'اسم العيادة' : 'Clinic name'}
                      className="min-h-[42px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                    />
                    <select
                      value={newClinicCountry}
                      onChange={(e) => setNewClinicCountry(e.target.value as CountryCode)}
                      className="min-h-[42px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                    >
                      <option value="EG">EG</option>
                      <option value="AE">AE</option>
                      <option value="SA">SA</option>
                    </select>
                    <Button
                      variant="primary"
                      disabled={!newClinicName.trim()}
                      onClick={async () => {
                        await createClinic({
                          name: newClinicName.trim(),
                          country: newClinicCountry,
                          plan: 'clinic',
                          status: 'active',
                          doctorsCount: 1,
                          activeUsersCount: 12,
                          mrrUsd: newClinicCountry === 'EG' ? 36 : 180,
                        });
                        setNewClinicName('');
                        await loadAll();
                      }}
                    >
                      {locale === 'ar' ? 'إضافة' : 'Add'}
                    </Button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-start border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-xs text-[var(--mute)]">
                        <th className="py-2.5 px-3 text-start">{locale === 'ar' ? 'العيادة' : 'Clinic'}</th>
                        <th className="py-2.5 px-3 text-start">{locale === 'ar' ? 'البلد' : 'Country'}</th>
                        <th className="py-2.5 px-3 text-start">{locale === 'ar' ? 'الباقة' : 'Plan'}</th>
                        <th className="py-2.5 px-3 text-start">{locale === 'ar' ? 'المرضى' : 'Active Users'}</th>
                        <th className="py-2.5 px-3 text-start">MRR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {clinics.map((c) => (
                        <tr key={c.id}>
                          <td className="py-3 px-3 font-medium">{c.name}</td>
                          <td className="py-3 px-3 font-code">{c.country}</td>
                          <td className="py-3 px-3">{c.plan}</td>
                          <td className="py-3 px-3 tabular-nums">{c.activeUsersCount}</td>
                          <td className="py-3 px-3 tabular-nums font-code">${c.mrrUsd}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}

          {/* A2 Doctor Verification */}
          {tab === 'verify' && (
            <Card className="space-y-4">
              <h3 className="font-semibold flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                <span>{t(locale, 'A2_verifyTab')}</span>
              </h3>
              {doctors.length === 0 ? (
                <p className="text-sm text-[var(--mute)]">
                  {locale === 'ar' ? 'لا يوجد أطباء مسجلون بعد.' : 'No registered doctors yet.'}
                </p>
              ) : (
                <div className="divide-y divide-[var(--line)]">
                  {doctors.map((d) => (
                    <div key={d.uid} className="py-3.5 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="font-semibold">د. {d.displayName}</div>
                        <div className="text-xs text-[var(--mute)]">
                          {d.clinicName} · <span className="font-code">{d.licenseNo}</span> ({d.authority}) · {d.country}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--bg)] border border-[var(--line)]">
                          {d.status}
                        </span>
                        {d.status !== 'verified' && (
                          <Button
                            variant="primary"
                            className="min-h-[40px] px-3 text-sm"
                            onClick={async () => {
                              await verifyOrRejectDoctor(d.uid, adminUid, true);
                              await loadAll();
                            }}
                          >
                            <Check className="w-4 h-4" strokeWidth={1.75} />
                            <span>{locale === 'ar' ? 'اعتماد' : 'Verify'}</span>
                          </Button>
                        )}
                        {d.status === 'pending' && (
                          <Button
                            variant="danger"
                            className="min-h-[40px] px-3 text-sm"
                            onClick={async () => {
                              await verifyOrRejectDoctor(d.uid, adminUid, false, 'License mismatch');
                              await loadAll();
                            }}
                          >
                            <X className="w-4 h-4" strokeWidth={1.75} />
                            <span>{locale === 'ar' ? 'رفض' : 'Reject'}</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {/* A2 Platform Country Safety Config */}
          {tab === 'config' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {configs.map((cfg) => (
                <Card key={cfg.country} className="space-y-3">
                  <div className="flex items-center gap-2 font-bold text-lg">
                    <Globe className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                    <span>{cfg.country}</span>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'إسعاف:' : 'Ambulance:'}</span>
                      <span className="font-code font-semibold">{cfg.emergencyAmbulance}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'شرطة:' : 'Police:'}</span>
                      <span className="font-code font-semibold">{cfg.emergencyPolice}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'دعم نفسي:' : 'Hotline:'}</span>
                      <span className="font-code font-semibold">{cfg.mentalHealthHotline}</span>
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    className="w-full min-h-[40px] text-sm"
                    onClick={async () => {
                      await upsertPlatformConfig(cfg, adminUid);
                      await loadAll();
                    }}
                  >
                    {locale === 'ar' ? 'تأكيد وحفظ في Firestore' : 'Sync to Firestore'}
                  </Button>
                </Card>
              ))}
            </div>
          )}

          {/* A2 Audit Log */}
          {tab === 'audit' && (
            <Card className="space-y-3">
              <h3 className="font-semibold flex items-center gap-2">
                <FileText className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                <span>{t(locale, 'A2_auditTab')}</span>
              </h3>
              <div className="divide-y divide-[var(--line)] text-sm">
                {audits.map((a) => (
                  <div key={a.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <span className="font-code text-xs px-2 py-0.5 rounded bg-[var(--bg)] border border-[var(--line)]">
                        {a.action}
                      </span>
                      <span className="ms-2 text-xs text-[var(--mute)]">
                        actor: <span className="font-code">{a.actorUid.slice(0, 10)}</span>
                        {a.reason ? ` · ${a.reason}` : ''}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
