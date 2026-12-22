import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { maskName } from '../lib/matchScore';
import { useTheme } from '../lib/theme';
import { GoConnectLogo } from './GoConnectLogo';
import { ThemeSwitcher } from './ThemeSwitcher';
import {
  BLUE_COLLAR_TRADES,
  FIELD_LIMITS,
  generateResumeCode,
  GREY_COLLAR_TRADES,
  sanitizeString,
  sanitizeStringList,
  validateLength,
} from '../lib/validation';
import {
  AvailabilityWindow,
  CollarType,
  ShiftPreference,
  UserRole,
  WagePeriod,
} from '../types/hiring';

interface OnboardingWizardProps {
  user: User;
  initialRole?: UserRole;
  onComplete: (role: UserRole) => void;
  onSignOut: () => void;
}

export function OnboardingWizard({
  user,
  initialRole,
  onComplete,
  onSignOut,
}: OnboardingWizardProps) {
  const { themePref } = useTheme();
  const [selectedRole, setSelectedRole] = useState<UserRole | null>(initialRole ?? null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Candidate Digital Resume fields
  const [fullName, setFullName] = useState(user.displayName ?? '');
  const [collarType, setCollarType] = useState<CollarType>('blue');
  const [primaryTrade, setPrimaryTrade] = useState<string>(BLUE_COLLAR_TRADES[0]);
  const [headline, setHeadline] = useState('Certified Industrial Technician · Immediate Shift Ready');
  const [experienceYears, setExperienceYears] = useState('3');
  const [educationLevel, setEducationLevel] = useState('ITI Trade Diploma');

  const [city, setCity] = useState('Pune');
  const [stateName, setStateName] = useState('Maharashtra');
  const [phone, setPhone] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [expectedWage, setExpectedWage] = useState('24000');
  const [wagePeriod, setWagePeriod] = useState<WagePeriod>('monthly');
  const [shiftPreference, setShiftPreference] = useState<ShiftPreference>('day');
  const [availability, setAvailability] = useState<AvailabilityWindow>('immediate');

  const [skillsInput, setSkillsInput] = useState('Panel Wiring, Preventive Maintenance, Multimeter Diagnostics');
  const [certificationsInput, setCertificationsInput] = useState('ITI Electrician, OSHA 10 Safety');
  const [languagesInput, setLanguagesInput] = useState('English, Hindi, Marathi');
  const [workHistorySummary, setWorkHistorySummary] = useState(
    '3 years maintaining three-phase motor controls, industrial switchgear, and scheduled plant safety checks across manufacturing units.'
  );
  const [requestImmediateVerification, setRequestImmediateVerification] = useState(true);
  const [verificationDocRef, setVerificationDocRef] = useState('');
  const [verificationAuthority, setVerificationAuthority] = useState('NCVT / State Skill Council');

  // Employer fields
  const [companyName, setCompanyName] = useState('');
  const [industry, setIndustry] = useState('Manufacturing & Logistics');
  const [companySize, setCompanySize] = useState<'1-20' | '21-100' | '101-500' | '500+'>('21-100');
  const [empCity, setEmpCity] = useState('Pune');
  const [empState, setEmpState] = useState('Maharashtra');
  const [empPhone, setEmpPhone] = useState('');
  const [empAddress, setEmpAddress] = useState('');
  const [companyAbout, setCompanyAbout] = useState('');
  const [replacementEnrolled, setReplacementEnrolled] = useState(true);

  const tradeChoices = collarType === 'blue' ? BLUE_COLLAR_TRADES : GREY_COLLAR_TRADES;

  const handleCollarSwitch = (next: CollarType) => {
    setCollarType(next);
    setPrimaryTrade(next === 'blue' ? BLUE_COLLAR_TRADES[0] : GREY_COLLAR_TRADES[0]);
  };

  const validateCandidateStep = (targetStep: number): string | null => {
    if (targetStep === 1) {
      return (
        validateLength(fullName, 'Full name', FIELD_LIMITS.fullName.min, FIELD_LIMITS.fullName.max) ||
        validateLength(headline, 'Resume headline', FIELD_LIMITS.headline.min, FIELD_LIMITS.headline.max) ||
        validateLength(primaryTrade, 'Primary trade', FIELD_LIMITS.primaryTrade.min, FIELD_LIMITS.primaryTrade.max) ||
        validateLength(educationLevel, 'Education level', FIELD_LIMITS.educationLevel.min, FIELD_LIMITS.educationLevel.max)
      );
    }
    if (targetStep === 2) {
      return (
        validateLength(city, 'City', FIELD_LIMITS.city.min, FIELD_LIMITS.city.max) ||
        validateLength(stateName, 'State', FIELD_LIMITS.state.min, FIELD_LIMITS.state.max) ||
        validateLength(phone, 'Phone number', FIELD_LIMITS.phone.min, FIELD_LIMITS.phone.max) ||
        validateLength(streetAddress, 'Residential street address', FIELD_LIMITS.streetAddress.min, FIELD_LIMITS.streetAddress.max)
      );
    }
    return validateLength(
      workHistorySummary,
      'Work history summary',
      FIELD_LIMITS.workHistorySummary.min,
      FIELD_LIMITS.workHistorySummary.max
    );
  };

  const handleCandidateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateCandidateStep(1) || validateCandidateStep(2) || validateCandidateStep(3);
    if (err) {
      setError(err);
      return;
    }
    if (requestImmediateVerification && verificationDocRef.trim().length < 3) {
      setError('Enter your ID or trade certificate reference number to submit for verification.');
      return;
    }

    setError(null);
    setSubmitting(true);
    const uid = user.uid;
    const cleanName = sanitizeString(fullName, FIELD_LIMITS.fullName.max);
    const resumeCode = generateResumeCode(uid);

    try {
      await setDoc(doc(db, 'users', uid), {
        uid,
        displayName: cleanName,
        role: 'candidate',
        themePref,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'users', uid, 'private', 'info'), {
        uid,
        fullName: cleanName,
        email: sanitizeString(user.email ?? 'user@example.com', FIELD_LIMITS.email.max),
        phone: sanitizeString(phone, FIELD_LIMITS.phone.max),
        whatsapp: sanitizeString(phone, FIELD_LIMITS.phone.max),
        streetAddress: sanitizeString(streetAddress, FIELD_LIMITS.streetAddress.max),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'resumes', uid), {
        candidateId: uid,
        resumeCode,
        maskedName: maskName(cleanName),
        headline: sanitizeString(headline, FIELD_LIMITS.headline.max),
        collarType,
        primaryTrade: sanitizeString(primaryTrade, FIELD_LIMITS.primaryTrade.max),
        experienceYears: Math.min(60, Math.max(0, Number(experienceYears) || 0)),
        city: sanitizeString(city, FIELD_LIMITS.city.max),
        state: sanitizeString(stateName, FIELD_LIMITS.state.max),
        expectedWage: Math.min(1000000, Math.max(0, Number(expectedWage) || 0)),
        wagePeriod,
        shiftPreference,
        availability,
        educationLevel: sanitizeString(educationLevel, FIELD_LIMITS.educationLevel.max),
        skills: sanitizeStringList(skillsInput, FIELD_LIMITS.skillsMaxItems),
        certifications: sanitizeStringList(certificationsInput, FIELD_LIMITS.certificationsMaxItems),
        languages: sanitizeStringList(languagesInput, FIELD_LIMITS.languagesMaxItems),
        workHistorySummary: sanitizeString(workHistorySummary, FIELD_LIMITS.workHistorySummary.max),
        verifiedBadge: requestImmediateVerification ? 'pending' : 'unverified',
        verificationNote: requestImmediateVerification ? 'Submitted during digital resume registration' : '',
        ratingAvg: 0,
        reviewCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (requestImmediateVerification) {
        const reqId = `ver_${uid}_init`;
        await setDoc(doc(db, 'verifications', reqId), {
          userId: uid,
          userName: cleanName,
          userRole: 'candidate',
          verificationType: 'trade_certificate',
          documentReference: sanitizeString(verificationDocRef, FIELD_LIMITS.documentReference.max),
          issuingAuthority: sanitizeString(verificationAuthority, FIELD_LIMITS.issuingAuthority.max),
          notes: `Submitted alongside Digital Resume ${resumeCode}`,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      onComplete('candidate');
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `resumes/${uid}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmployerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err =
      validateLength(companyName, 'Company name', FIELD_LIMITS.companyName.min, FIELD_LIMITS.companyName.max) ||
      validateLength(industry, 'Industry', FIELD_LIMITS.industry.min, FIELD_LIMITS.industry.max) ||
      validateLength(empCity, 'City', FIELD_LIMITS.city.min, FIELD_LIMITS.city.max) ||
      validateLength(empState, 'State', FIELD_LIMITS.state.min, FIELD_LIMITS.state.max) ||
      validateLength(empPhone, 'Contact phone', FIELD_LIMITS.phone.min, FIELD_LIMITS.phone.max) ||
      validateLength(empAddress, 'Facility address', FIELD_LIMITS.streetAddress.min, FIELD_LIMITS.streetAddress.max) ||
      validateLength(companyAbout, 'Company description', FIELD_LIMITS.companyAbout.min, FIELD_LIMITS.companyAbout.max);

    if (err) {
      setError(err);
      return;
    }

    setError(null);
    setSubmitting(true);
    const uid = user.uid;
    const cleanCompany = sanitizeString(companyName, FIELD_LIMITS.companyName.max);

    try {
      await setDoc(doc(db, 'users', uid), {
        uid,
        displayName: cleanCompany,
        role: 'employer',
        themePref,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'users', uid, 'private', 'info'), {
        uid,
        email: sanitizeString(user.email ?? 'employer@example.com', FIELD_LIMITS.email.max),
        phone: sanitizeString(empPhone, FIELD_LIMITS.phone.max),
        streetAddress: sanitizeString(empAddress, FIELD_LIMITS.streetAddress.max),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'employers', uid), {
        employerId: uid,
        companyName: cleanCompany,
        industry: sanitizeString(industry, FIELD_LIMITS.industry.max),
        city: sanitizeString(empCity, FIELD_LIMITS.city.max),
        state: sanitizeString(empState, FIELD_LIMITS.state.max),
        companySize,
        about: sanitizeString(companyAbout, FIELD_LIMITS.companyAbout.max),
        verifiedEmployer: false,
        replacementGuaranteeEnrolled: replacementEnrolled,
        ratingAvg: 0,
        reviewCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      onComplete('employer');
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `employers/${uid}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] overflow-x-clip">
      <header className="bg-[var(--surface)] border-b border-[var(--border)] px-3 sm:px-6 py-3">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <GoConnectLogo size="md" />
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-[var(--text-muted)]">
            <ThemeSwitcher compact />
            <span className="hidden sm:inline truncate max-w-[200px]">{user.email}</span>
            <button
              type="button"
              onClick={onSignOut}
              className="px-3 min-h-[44px] border border-[var(--border)] rounded-xl text-[var(--text)] bg-[var(--bg)] hover:bg-[var(--surface-2)] whitespace-nowrap font-semibold"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-3 sm:px-6 py-6 sm:py-10 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        {!selectedRole ? (
          <div className="space-y-6">
            <div className="max-w-2xl">
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text)] tracking-tight">
                Select your account type to get started
              </h1>
              <p className="text-sm sm:text-base text-[var(--text-muted)] mt-2">
                Job seekers instantly build a standardized digital resume. Employers set up their
                facility profile to post shifts and track verified applicants.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <button
                type="button"
                onClick={() => setSelectedRole('candidate')}
                className="text-left bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--blue-text)] rounded-xl p-7 transition-colors space-y-4"
              >
                <div className="w-10 h-10 rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)] flex items-center justify-center">
                  <FileText className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold text-[var(--text)]">
                    I am a Job Seeker (Candidate)
                  </h2>
                  <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                    Answer key trade, shift, and wage questions to instantly generate and save your
                    digital resume, apply to open jobs, and earn a Verified Badge.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--blue-text)]">
                  Build Instant Digital Resume <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedRole('employer')}
                className="text-left bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--blue-text)] rounded-xl p-7 transition-colors space-y-4"
              >
                <div className="w-10 h-10 rounded-lg bg-[var(--green-tint)] text-[var(--green-text)] flex items-center justify-center">
                  <Building2 className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold text-[var(--text)]">
                    I am an Employer / Recruiter
                  </h2>
                  <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                    Post blue and grey collar openings, browse verified digital resumes, message
                    candidates directly, and activate 30-day free replacement protection.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--blue-text)]">
                  Set Up Employer Account <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </span>
              </button>
            </div>
          </div>
        ) : selectedRole === 'candidate' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <form
              onSubmit={handleCandidateSubmit}
              className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-8 space-y-6"
            >
              <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
                <div>
                  <button
                    type="button"
                    onClick={() => setSelectedRole(null)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] mb-1"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Change role
                  </button>
                  <h1 className="font-display text-xl font-bold text-[var(--text)]">
                    Instant Digital Resume Builder
                  </h1>
                </div>
                <span className="text-xs font-mono font-medium text-[var(--text-muted)] tabular-nums">
                  Step {step} of 3
                </span>
              </div>

              {error && (
                <div className="p-3.5 bg-[var(--danger-tint)] border border-[var(--danger)] rounded-lg text-sm text-[var(--danger)] flex items-center gap-2 font-medium">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {step === 1 && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      required
                      placeholder="e.g. Rajesh Kumar"
                      className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                      Workforce Category
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => handleCollarSwitch('blue')}
                        className={`p-3 text-left border rounded-lg transition-colors ${
                          collarType === 'blue'
                            ? 'border-[var(--blue-text)] bg-[var(--blue-tint)] text-[var(--text)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        <p className="text-sm font-semibold text-[var(--text)]">Blue Collar Trade</p>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          Electrical, CNC, Welding, Drivers, Warehouse
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCollarSwitch('grey')}
                        className={`p-3 text-left border rounded-lg transition-colors ${
                          collarType === 'grey'
                            ? 'border-[var(--blue-text)] bg-[var(--blue-tint)] text-[var(--text)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        <p className="text-sm font-semibold text-[var(--text)]">Grey Collar Operations</p>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          Supervisors, QA, Safety, Dispatch, Field Service
                        </p>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        Primary Trade / Role
                      </label>
                      <select
                        value={primaryTrade}
                        onChange={(e) => setPrimaryTrade(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      >
                        {tradeChoices.map((trade) => (
                          <option key={trade} value={trade}>
                            {trade}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        Years of Experience
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={experienceYears}
                        onChange={(e) => setExperienceYears(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                      Professional Headline
                    </label>
                    <input
                      type="text"
                      value={headline}
                      onChange={(e) => setHeadline(e.target.value)}
                      required
                      placeholder="e.g. Certified CNC Operator · Fanuc & Siemens Controls"
                      className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                      Education / Vocational Qualification
                    </label>
                    <input
                      type="text"
                      value={educationLevel}
                      onChange={(e) => setEducationLevel(e.target.value)}
                      required
                      placeholder="e.g. ITI Diploma / 12th Pass / Polytechnic"
                      className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    />
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const errMsg = validateCandidateStep(1);
                        if (errMsg) {
                          setError(errMsg);
                        } else {
                          setError(null);
                          setStep(2);
                        }
                      }}
                      className="inline-flex items-center gap-2 px-5 min-h-[48px] py-2.5 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg"
                    >
                      Continue to Location & Shift
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        City
                      </label>
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        required
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        State / Region
                      </label>
                      <input
                        type="text"
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        required
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        Phone Number (Private)
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        required
                        placeholder="+91 98765 43210"
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        Street Address (Private)
                      </label>
                      <input
                        type="text"
                        value={streetAddress}
                        onChange={(e) => setStreetAddress(e.target.value)}
                        required
                        placeholder="Sector 12, Industrial Area"
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        Expected Wage (₹)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={expectedWage}
                        onChange={(e) => setExpectedWage(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        Wage Basis
                      </label>
                      <select
                        value={wagePeriod}
                        onChange={(e) => setWagePeriod(e.target.value as WagePeriod)}
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      >
                        <option value="monthly">Per Month</option>
                        <option value="hourly">Per Hour</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        Shift Preference
                      </label>
                      <select
                        value={shiftPreference}
                        onChange={(e) => setShiftPreference(e.target.value as ShiftPreference)}
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      >
                        <option value="day">Day Shift</option>
                        <option value="night">Night Shift</option>
                        <option value="rotational">Rotational Shift</option>
                        <option value="flexible">Flexible (Any Shift)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        Joining Availability
                      </label>
                      <select
                        value={availability}
                        onChange={(e) => setAvailability(e.target.value as AvailabilityWindow)}
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      >
                        <option value="immediate">Immediate</option>
                        <option value="15_days">Within 15 Days</option>
                        <option value="30_days">Within 30 Days</option>
                      </select>
                    </div>
                  </div>

                  <div className="pt-2 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="inline-flex items-center gap-1.5 px-4 min-h-[48px] py-2.5 text-sm font-medium text-[var(--text)] border border-[var(--border)] rounded-lg bg-[var(--bg)] hover:bg-[var(--surface-2)]"
                    >
                      <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const errMsg = validateCandidateStep(2);
                        if (errMsg) {
                          setError(errMsg);
                        } else {
                          setError(null);
                          setStep(3);
                        }
                      }}
                      className="inline-flex items-center gap-2 px-5 min-h-[48px] py-2.5 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg"
                    >
                      Continue to Skills & Verification
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                      Key Hands-On Skills (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={skillsInput}
                      onChange={(e) => setSkillsInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        Certifications / Licenses
                      </label>
                      <input
                        type="text"
                        value={certificationsInput}
                        onChange={(e) => setCertificationsInput(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        Spoken Languages
                      </label>
                      <input
                        type="text"
                        value={languagesInput}
                        onChange={(e) => setLanguagesInput(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                      Work History & Equipment Summary
                    </label>
                    <textarea
                      rows={3}
                      value={workHistorySummary}
                      onChange={(e) => setWorkHistorySummary(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    />
                  </div>

                  <div className="p-4 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg space-y-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={requestImmediateVerification}
                        onChange={(e) => setRequestImmediateVerification(e.target.checked)}
                        className="mt-1 rounded border-[var(--border)] accent-[var(--blue-fill)]"
                      />
                      <div>
                        <span className="text-sm font-semibold text-[var(--text)] inline-flex items-center gap-1.5">
                          <BadgeCheck className="w-4 h-4 text-[var(--green-text)]" aria-hidden="true" />
                          Apply for Verified Tradesperson Badge immediately
                        </span>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          Administrators review your certificate or license ID to mark your resume
                          as Verified.
                        </p>
                      </div>
                    </label>

                    {requestImmediateVerification && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <input
                          type="text"
                          value={verificationDocRef}
                          onChange={(e) => setVerificationDocRef(e.target.value)}
                          placeholder="Certificate / License Reference No."
                          className="px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                        />
                        <input
                          type="text"
                          value={verificationAuthority}
                          onChange={(e) => setVerificationAuthority(e.target.value)}
                          placeholder="Issuing Body (e.g. NCVT / OSHA)"
                          className="px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                        />
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="inline-flex items-center gap-1.5 px-4 min-h-[48px] py-2.5 text-sm font-medium text-[var(--text)] border border-[var(--border)] rounded-lg bg-[var(--bg)] hover:bg-[var(--surface-2)]"
                    >
                      <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center gap-2 px-5 min-h-[48px] py-2.5 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 disabled:opacity-60 rounded-lg"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      {submitting ? 'Saving Resume...' : 'Save & Generate Digital Resume'}
                    </button>
                  </div>
                </div>
              )}
            </form>

            {/* Live Instant Digital Resume Preview */}
            <aside className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 space-y-4 sticky top-6">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <span className="text-xs font-semibold text-[var(--text-muted)]">
                  Live Digital Resume Preview
                </span>
                <span className="font-mono text-xs text-[var(--text-muted)]">
                  {generateResumeCode(user.uid)}
                </span>
              </div>

              <div className="space-y-1">
                <p className="text-xs text-[var(--text-muted)]">
                  {collarType === 'blue' ? 'Blue Collar Skilled Trade' : 'Grey Collar Technical & Ops'}
                </p>
                <h2 className="font-display text-lg font-bold text-[var(--text)]">
                  {fullName || 'Your Name'}
                </h2>
                <p className="text-sm text-[var(--text)]">{headline || 'Professional Headline'}</p>
                <p className="text-xs text-[var(--text-muted)] pt-1">
                  {primaryTrade} · {experienceYears || 0} yrs · {city || 'City'}, {stateName || 'State'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 py-3 border-y border-[var(--border)] text-xs">
                <div>
                  <span className="text-[var(--text-muted)]">Expected Pay</span>
                  <p className="font-mono font-semibold text-[var(--text)] tabular-nums mt-0.5">
                    ₹{(Number(expectedWage) || 0).toLocaleString('en-IN')}/
                    {wagePeriod === 'hourly' ? 'hr' : 'mo'}
                  </p>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Shift & Joining</span>
                  <p className="font-semibold text-[var(--text)] capitalize mt-0.5">
                    {shiftPreference} · {availability.replace('_', ' ')}
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <p className="font-semibold text-[var(--text-muted)]">Skills</p>
                  <p className="text-[var(--text)] mt-0.5">
                    {sanitizeStringList(skillsInput, 12).join(' · ') || '—'}
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-[var(--text-muted)]">Certifications</p>
                  <p className="text-[var(--text)] mt-0.5">
                    {sanitizeStringList(certificationsInput, 8).join(' · ') || '—'}
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-[var(--text-muted)]">Work Summary</p>
                  <p className="text-[var(--text-muted)] mt-0.5 leading-relaxed line-clamp-4">
                    {workHistorySummary}
                  </p>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          <form
            onSubmit={handleEmployerSubmit}
            className="max-w-2xl mx-auto bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-8 space-y-5"
          >
            <div className="border-b border-[var(--border)] pb-4">
              <button
                type="button"
                onClick={() => setSelectedRole(null)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] mb-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Change role
              </button>
              <h1 className="font-display text-xl font-bold text-[var(--text)]">
                Employer & Facility Registration
              </h1>
              <p className="text-sm text-[var(--text-muted)] mt-1">
                Create your employer workspace to post shifts and track applications.
              </p>
            </div>

            {error && (
              <div className="p-3.5 bg-[var(--danger-tint)] border border-[var(--danger)] rounded-lg text-sm text-[var(--danger)] flex items-center gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                  Company / Plant Name
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  required
                  placeholder="e.g. Precision Axle Works Pvt Ltd"
                  className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                  Industry Sector
                </label>
                <input
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">City</label>
                <input
                  type="text"
                  value={empCity}
                  onChange={(e) => setEmpCity(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">State</label>
                <input
                  type="text"
                  value={empState}
                  onChange={(e) => setEmpState(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                  Workforce Size
                </label>
                <select
                  value={companySize}
                  onChange={(e) =>
                    setCompanySize(e.target.value as '1-20' | '21-100' | '101-500' | '500+')
                  }
                  className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="1-20">1–20 staff</option>
                  <option value="21-100">21–100 staff</option>
                  <option value="101-500">101–500 staff</option>
                  <option value="500+">500+ staff</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                  Hiring Manager Phone (Private)
                </label>
                <input
                  type="tel"
                  value={empPhone}
                  onChange={(e) => setEmpPhone(e.target.value)}
                  required
                  placeholder="+91 98200 11223"
                  className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                  Facility Address (Private)
                </label>
                <input
                  type="text"
                  value={empAddress}
                  onChange={(e) => setEmpAddress(e.target.value)}
                  required
                  placeholder="Plot 42, MIDC Industrial Estate"
                  className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                Facility & Shift Overview
              </label>
              <textarea
                rows={3}
                value={companyAbout}
                onChange={(e) => setCompanyAbout(e.target.value)}
                required
                placeholder="Describe your plant operations, safety standards, and typical shifts..."
                className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              />
            </div>

            <label className="flex items-start gap-2.5 p-4 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={replacementEnrolled}
                onChange={(e) => setReplacementEnrolled(e.target.checked)}
                className="mt-1 rounded border-[var(--border)] accent-[var(--blue-fill)]"
              />
              <div>
                <span className="text-sm font-semibold text-[var(--text)] inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[var(--blue-text)]" aria-hidden="true" />
                  Activate 30-Day Free-of-Cost Replacement Guarantee
                </span>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Covers all hired placements against no-show or early attrition for 30 days at ₹0
                  replacement fee.
                </p>
              </div>
            </label>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 min-h-[48px] py-2.5 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 disabled:opacity-60 rounded-lg"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                {submitting ? 'Creating Workspace...' : 'Create Employer Workspace'}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
