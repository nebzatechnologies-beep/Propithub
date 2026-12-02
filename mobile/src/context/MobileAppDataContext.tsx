import React, { createContext, useContext, useState, useEffect, useMemo, useRef } from 'react';
import { reconcilePortfolio } from '../lib/portfolioReconcile';
import { normalizeCurrencyCode } from '../lib/currencyService';
import { Platform, Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, doc, onSnapshot, setDoc, deleteDoc, getDocs, query, where, or, type Query } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions, isFirebaseConfigured, createSecondaryAuthUser } from '../lib/firebase';
import { useMobileAuth } from './MobileAuthContext';
import {
  MobileProperty,
  MobileUnit,
  MobileTenantRecord,
  MobileAgreement,
  MobileInvoice,
  MobilePaymentTransaction,
  MobileTicket,
  MobileMoveOut,
  MobileStaffMember,
  MobileInAppNotification,
  MobilePlanUsage,
  MobilePaymentMethodsConfig,
  MobileAnnouncement,
  MobileTenancyRequest,
  MobilePropertyManager,
  MobileManagerPayout,
  MobileStaffScheduleItem,
  MobilePlatformSupportTicket,
  MobileTenantReview,
  MobilePlan,
  MobilePlatformInvoice,
  MobilePlatformInvoiceTemplateConfig,
  MobileOwnerSettings,
  MobilePlatformGateways,
  MobileUserProfile,
  MobileRenewalItem,
  MobileCashHandoverClaim,
  MobileCommunicationLog,
  MobileCommsConfig,
  MobileLateFeeSettings,
  MobileDepositSettlement,
  MobileAgreementTemplate,
  MobilePropertyEnquiry,
  ListingBoostPlan,
  DEFAULT_BOOST_PLANS,
} from '../types';
import { calculateMobileInvoiceLateFee } from '../lib/lateFeeService';
import { DEFAULT_CURRENCY_SYMBOL, formatCurrencyAmount } from '../lib/currencyService';
import { uploadOrCompressDocument, getObjectByteSize } from '../lib/imageUploader';
import { generateTempPassword } from '../lib/tempPassword';
import { docData } from '../lib/firestoreData';

export const DEFAULT_CASH_CLAIMS: MobileCashHandoverClaim[] = [];
export const DEFAULT_TENANCY_REQUESTS: MobileTenancyRequest[] = [];
export const DEFAULT_MANAGER_PAYOUTS: MobileManagerPayout[] = [];

export const DEFAULT_PLANS: MobilePlan[] = [
  {
    id: 'free_trial',
    name: 'Free Trial',
    price: 0,
    properties: 2,
    units: 10,
    tenants: 10,
    managers: 1,
    staff: 2,
    owners: 1,
    isTrialOnly: true,
  },
  {
    id: 'starter',
    name: 'Starter',
    price: 29,
    properties: 2,
    units: 10,
    tenants: 10,
    managers: 1,
    staff: 2,
    owners: 1,
  },
  {
    id: 'growth',
    name: 'Growth',
    price: 79,
    properties: 8,
    units: 50,
    tenants: 50,
    managers: 3,
    staff: 8,
    owners: 1,
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    price: 199,
    properties: 50,
    units: 500,
    tenants: 500,
    managers: 15,
    staff: 50,
    owners: 1,
  },
];

export const DEFAULT_PLATFORM_GATEWAYS: MobilePlatformGateways = {
  stripe: { enabled: false, pubKey: '' },
  razorpay: { enabled: false, keyId: '' },
  paypal: { enabled: false, clientId: '' },
  easebuzz: { enabled: false, connected: false, merchantKey: '', salt: '', subMerchantId: '', mode: 'live' },
  mock: { enabled: false },
};

export const DEFAULT_COMMS_CONFIG: MobileCommsConfig = {
  twilioSid: '',
  twilioAuthToken: '',
  twilioConnected: false,
  twilioNumber: '',
  sendgridKey: '',
  sendgridConnected: false,
  sendgridFrom: 'notifications@propithub.app',
};

export interface MobileAppState {
  properties: MobileProperty[];
  units: MobileUnit[];
  tenants: MobileTenantRecord[];
  agreements: MobileAgreement[];
  invoices: MobileInvoice[];
  payments: MobilePaymentTransaction[];
  tickets: MobileTicket[];
  moveOuts: MobileMoveOut[];
  staff: MobileStaffMember[];
  propertyManagers: MobilePropertyManager[];
  managerPayouts: MobileManagerPayout[];
  staffSchedules: MobileStaffScheduleItem[];
  notifications: MobileInAppNotification[];
  announcements: MobileAnnouncement[];
  paymentMethods: MobilePaymentMethodsConfig;
  tenancyRequests: MobileTenancyRequest[];
  renewals: MobileRenewalItem[];
  platformSupport: MobilePlatformSupportTicket[];
  reviews: MobileTenantReview[];
  plans: MobilePlan[];
  boostPlans: ListingBoostPlan[];
  platformInvoices: MobilePlatformInvoice[];
  platformInvoiceTemplate?: MobilePlatformInvoiceTemplateConfig;
  ownerSettings: Record<string, MobileOwnerSettings>;
  platformGateways: MobilePlatformGateways;
  defaultTrialDays: number;
  annualDiscountPercent: number;
  users: MobileUserProfile[];
  cashClaims: MobileCashHandoverClaim[];
  communicationLogs: MobileCommunicationLog[];
  commsConfig: MobileCommsConfig;
  lateFeeSettings: MobileLateFeeSettings;
  depositSettlements: MobileDepositSettlement[];
  agreementTemplates: MobileAgreementTemplate[];
  enquiries: MobilePropertyEnquiry[];
}

export const DEFAULT_MOBILE_LATE_FEE_SETTINGS: MobileLateFeeSettings = {
  enabled: true,
  graceDays: 5,
  type: 'daily_fixed',
  value: 50,
  cap: 500,
};

const INITIAL_STATE: MobileAppState = {
  properties: [],
  units: [],
  tenants: [],
  agreements: [],
  invoices: [],
  payments: [],
  tickets: [],
  moveOuts: [],
  staff: [],
  propertyManagers: [],
  managerPayouts: [],
  staffSchedules: [],
  notifications: [],
  announcements: [],
  paymentMethods: {},
  tenancyRequests: [],
  renewals: [],
  platformSupport: [],
  reviews: [],
  plans: DEFAULT_PLANS,
  boostPlans: DEFAULT_BOOST_PLANS,
  platformInvoices: [],
  ownerSettings: {},
  platformGateways: DEFAULT_PLATFORM_GATEWAYS,
  defaultTrialDays: 14,
  annualDiscountPercent: 20,
  users: [],
  cashClaims: [],
  communicationLogs: [],
  commsConfig: DEFAULT_COMMS_CONFIG,
  lateFeeSettings: DEFAULT_MOBILE_LATE_FEE_SETTINGS,
  depositSettlements: [],
  agreementTemplates: [],
  enquiries: [],
};


interface MobileAppDataContextType {
  state: MobileAppState;
  planUsage: MobilePlanUsage;
  saveProperty: (prop: MobileProperty, units?: MobileUnit[]) => void;
  saveUnit: (unit: MobileUnit) => void;
  deleteUnit: (unitId: string) => void;
  saveAgreement: (agreement: MobileAgreement) => void;
  saveAgreementTemplate: (template: MobileAgreementTemplate) => Promise<void>;
  deleteAgreementTemplate: (templateId: string) => Promise<void>;
  deleteAgreement: (agreementId: string) => Promise<void>;
  deleteTenancyRequest: (requestId: string) => Promise<void>;
  addAgreement: (agreement: MobileAgreement) => void;
  updateAgreement: (agreementId: string, updates: Partial<MobileAgreement>) => void;
  saveInvoice: (invoice: MobileInvoice) => void;
  markInvoicePaid: (
    invoiceId: string,
    paymentMethod: string,
    receiptNumber?: string,
    additionalMetadata?: {
      lateFeeApplied?: number;
      lateFeeCalculation?: string;
      finalTotal?: number;
      transactionId?: string;
    },
    transactionId?: string
  ) => void;
  waiveInvoiceLateFee: (invoiceId: string, reason?: string) => Promise<void>;
  updateLateFeeSettings: (settings: Partial<MobileLateFeeSettings>, ownerId?: string) => Promise<void>;
  savePayment: (payment: MobilePaymentTransaction) => void;
  recordPayment: (payment: MobilePaymentTransaction) => void;
  confirmOfflinePayment: (paymentId: string) => Promise<boolean>;
  rejectOfflinePayment: (paymentId: string, reason: string) => void;
  savePaymentMethods: (methods: MobilePaymentMethodsConfig, ownerId?: string) => void;
  saveAnnouncement: (announcement: MobileAnnouncement) => void;
  togglePinAnnouncement: (id: string) => void;
  archiveAnnouncement: (id: string) => void;
  deleteAnnouncement: (id: string) => void;
  acknowledgeAnnouncement: (id: string, userId?: string) => void;
  sendTenancyRequest: (req: MobileTenancyRequest) => void;
  updateTenancyRequest: (id: string, status: 'accepted' | 'declined' | 'cancelled') => void;
  submitEnquiry?: (enquiry: Omit<MobilePropertyEnquiry, 'id' | 'createdAt' | 'status'>) => Promise<void>;
  updateEnquiryStatus?: (id: string, status: 'new' | 'reviewed' | 'onboarded' | 'contacted' | 'archived') => Promise<void>;
  saveTicket: (ticket: MobileTicket) => void;
  updateTicket: (ticketId: string, updates: Partial<MobileTicket>) => void;
  sendStaffPaymentReminder: (ticketId: string) => void;
  saveMoveOut: (moveout: MobileMoveOut) => void;
  addMoveOut: (moveout: MobileMoveOut) => void;
  updateMoveOut: (moveOutId: string, updates: Partial<MobileMoveOut>) => void;
  createDepositSettlement: (settlement: Partial<MobileMoveOut> & Partial<MobileDepositSettlement>) => void;
  completeDepositPayout: (
    settlementId: string,
    payoutDetails?: { method?: string; referenceNo?: string; notes?: string }
  ) => Promise<void>;
  saveDepositSettlement: (settlement: MobileDepositSettlement) => Promise<void>;
  respondToDepositSettlement: (
    settlementId: string,
    status: 'approved' | 'rejected' | 'contested',
    notes?: string,
    payoutDetails?: any
  ) => Promise<void>;
  confirmRefundReceipt: (claimOrMoveOutOrSettleId: string) => Promise<void>;
  confirmCashClaim: (claimOrMoveOutId: string) => void;
  rejectCashClaim: (claimOrMoveOutId: string, reason?: string) => void;
  submitCashClaim: (claimData: any) => Promise<string>;
  saveTenant: (tenant: MobileTenantRecord, password?: string) => Promise<string | void>;
  addTenant: (tenant: MobileTenantRecord, password?: string) => Promise<string | void>;
  addStaff: (member: MobileStaffMember, password?: string) => Promise<{ uid: string; emailStatus?: 'sent' | 'failed'; birdStatus?: string; emailError?: string }>;
  saveManager: (manager: MobilePropertyManager, password?: string) => Promise<{ uid: string; emailStatus?: 'sent' | 'failed'; birdStatus?: string; emailError?: string }>;
  deleteManager: (managerId: string) => void;
  reassignManagerProperty: (managerId: string, propertyId: string | null) => Promise<void>;
  recordManagerPayout: (payout: MobileManagerPayout) => void;
  saveStaffSchedule: (item: MobileStaffScheduleItem) => void;
  deleteStaffSchedule: (id: string) => void;
  updatePlanUsage: (updates: Partial<MobilePlanUsage>) => void;
  markNotificationRead: (notifId: string) => void;
  markAllNotificationsRead: () => void;
  createPlatformSupportTicket: (ticket: Omit<MobilePlatformSupportTicket, 'id' | 'createdAt' | 'status'> & { id?: string }) => Promise<MobilePlatformSupportTicket>;
  resolvePlatformSupportTicket: (ticketId: string, reply?: string) => Promise<void>;
  saveReview: (review: MobileTenantReview) => Promise<void>;
  savePlatformInvoice: (invoice: MobilePlatformInvoice) => Promise<void>;
  saveOwnerSettings: (ownerId: string, settings: Partial<MobileOwnerSettings>) => Promise<void>;
  isOwnerPlanActive: (ownerId?: string) => boolean;
  approveSignedAgreement: (agreementId: string, signatoryName?: string, notes?: string) => Promise<string>;
  rejectSignedAgreement: (agreementId: string, reason: string) => Promise<void>;
  requestLeaseRenewal: (unit: string, tenantNotes?: string, propertyId?: string) => Promise<void>;
  offerLeaseRenewal: (
    unit: string,
    terms: {
      currentRent: number;
      percentageIncrease: number;
      proposedRent: number;
      termMonths: number;
      newLeaseStart: string;
      newLeaseEnd: string;
      ownerNotes?: string;
      ownerAgreementFileUrl?: string | null;
      ownerAgreementFileName?: string | null;
      ownerAgreementFileSize?: number | null;
      currency?: string;
      propertyId?: string;
    }
  ) => Promise<void>;
  submitTenantSignedRenewal: (
    unit: string,
    fileData: string,
    fileName: string,
    fileSize?: number,
    propertyId?: string
  ) => Promise<void>;
  respondToLeaseRenewal: (
    unit: string,
    decision: 'accepted' | 'rejected',
    feedback?: string,
    propertyId?: string
  ) => Promise<void>;
  approveLeaseRenewal: (unit: string, propertyId?: string) => Promise<void>;
  logCommunication: (entry: Omit<MobileCommunicationLog, 'id' | 'createdAt'>) => Promise<string>;
  saveCommsConfig: (config: Partial<MobileCommsConfig>) => Promise<void>;
  selectedTenantUnitId: string | null;
  setSelectedTenantUnitId: (unitId: string | null) => void;
  updateAgreementAutopay: (agreementId: string, autopayData: Partial<NonNullable<MobileAgreement['autopay']>>) => Promise<void>;
  cancelAgreementAutopay: (agreementId: string) => Promise<void>;
  updateOwnerAutopay: (ownerId: string, mandateData: Partial<NonNullable<MobileOwnerSettings['subscriptionMandate']>>) => Promise<void>;
  cancelOwnerAutopay: (ownerId: string) => Promise<void>;
}


const MobileAppDataContext = createContext<MobileAppDataContextType | undefined>(undefined);

const cleanFirestoreObject = (obj: any): any => {
  if (obj === null || obj === undefined) return null;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(cleanFirestoreObject);
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = cleanFirestoreObject(value);
    }
  }
  return cleaned;
};

export const MobileAppDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, role, isAuthenticated } = useMobileAuth();
  const [rawState, setRawState] = useState<MobileAppState>(INITIAL_STATE);
  const setState = setRawState;
  const [selectedTenantUnitId, setSelectedTenantUnitId] = useState<string | null>(null);


  const handleSyncError = (name: string, err: any) => {
    if (err?.code === 'permission-denied') {
      // Role is restricted by Firestore security rules or unauthenticated.
      // Suppress noisy warning in mobile console to prevent React Native LogBox popups.
      return;
    }
    console.warn(`Firestore ${name} sync error:`, err);
  };

  // 1. Universally readable public Firestore collections (always active)
  useEffect(() => {
    if (!isFirebaseConfigured) return;

    const unsubReviews = onSnapshot(collection(db, 'reviews'), (snap) => {
      const items: MobileTenantReview[] = [];
      snap.forEach((d) => {
        const raw = docData(d) as any;
        const ownerVal = raw.owner || raw.ownerName || 'Property Owner';
        const byVal = raw.by || raw.tenantName || 'Verified Resident';
        const textVal = raw.text || raw.comment || '';
        items.push({
          ...raw,
          id: d.id,
          owner: ownerVal,
          ownerName: raw.ownerName || ownerVal,
          by: byVal,
          tenantName: raw.tenantName || byVal,
          text: textVal,
          comment: raw.comment || textVal,
        } as MobileTenantReview);
      });
      setState((prev) => ({ ...prev, reviews: items }));
    }, (err) => handleSyncError('reviews', err));

    const unsubPlans = onSnapshot(collection(db, 'plans'), (snap) => {
      const items: MobilePlan[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobilePlan));
      if (items.length > 0) {
        setState((prev) => ({ ...prev, plans: items }));
      }
    }, (err) => handleSyncError('plans', err));

    const unsubBoostPlans = onSnapshot(collection(db, 'listingBoostPlans'), (snap) => {
      const items: ListingBoostPlan[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as ListingBoostPlan));
      if (items.length > 0) {
        setState((prev) => ({ ...prev, boostPlans: items }));
      }
    }, (err) => handleSyncError('listingBoostPlans', err));

    const unsubGateways = onSnapshot(doc(db, 'platformConfig', 'gateways'), (snap) => {
      if (snap.exists()) {
        const data = docData(snap);
        if (data && data.platformGateways) {
          setState((prev) => ({
            ...prev,
            platformGateways: {
              ...prev.platformGateways,
              ...data.platformGateways,
            },
          }));
        }
      }
    }, (err) => handleSyncError('gateways', err));

    const unsubTrial = onSnapshot(doc(db, 'platformConfig', 'trialPolicy'), (snap) => {
      if (snap.exists()) {
        const data = docData(snap);
        const hasDays = typeof data.defaultTrialDays === 'number';
        const hasDiscount = typeof data.annualDiscountPercent === 'number';
        if (hasDays || hasDiscount) {
          setState((prev) => ({
            ...prev,
            ...(hasDays ? { defaultTrialDays: Math.max(0, data.defaultTrialDays) } : {}),
            ...(hasDiscount ? { annualDiscountPercent: Math.min(90, Math.max(0, data.annualDiscountPercent)) } : {}),
          }));
        }
      }
    }, (err) => handleSyncError('trialPolicy', err));

    return () => {
      unsubReviews();
      unsubPlans();
      unsubBoostPlans();
      unsubGateways();
      unsubTrial();
    };
  }, []);

  // 2. Authenticated real-time sync with protected Firestore collections (only active when signed in)
  useEffect(() => {
    if (!isFirebaseConfigured || !isAuthenticated || !user) return;

    // ACCESS FOLLOWS THE ORGANISATION TREE (mirrors firestore.rules and the web app - keep all three in step).
    // Rules are not filters, so each listener asks only for what this role may read.
    const scopeRole = String(role || (user as any).role || '');
    const scopeUid = String(user.id);
    const scopeEmail = String((user as any).email || '').toLowerCase();
    const O: string | null =
      scopeRole === 'owner' ? scopeUid : ['manager', 'staff', 'tenant'].includes(scopeRole) ? ((user as any).ownerId || null) : null;
    const isSA = scopeRole === 'superadmin' || scopeRole === 'admin';
    const manage = scopeRole === 'owner' || scopeRole === 'manager';
    const isTenant = scopeRole === 'tenant';
    const ownedBy = (n: string): Query | null => (O ? query(collection(db, n), where('ownerId', '==', O)) : null);
    const mineOnly = (n: string): Query => query(collection(db, n), where('tenantId', '==', scopeUid));
    const mineOrEmail = (n: string, emailField: string): Query =>
      scopeEmail ? query(collection(db, n), or(where('tenantId', '==', scopeUid), where(emailField, '==', scopeEmail))) : mineOnly(n);
    const scopedQuery = (name: string): Query | null => {
      if (isSA) return collection(db, name);
      switch (name) {
        case 'tenants':
          if (manage) return ownedBy(name);
          return isTenant ? query(collection(db, name), where('id', '==', scopeUid)) : null;
        case 'properties':
          if (isTenant) return O ? ownedBy(name) : collection(db, name);
          return ownedBy(name);
        case 'units':
          if (isTenant) return query(collection(db, name), or(where('currentTenantId', '==', scopeUid), where('isListedPublicly', '==', true)));
          return ownedBy(name);
        case 'tickets':
          return isTenant ? mineOnly(name) : ownedBy(name);
        case 'staff':
        case 'staffSchedules':
        case 'propertyManagers':
          return isTenant ? null : ownedBy(name);
        case 'agreements':
        case 'tenancyRequests':
          return manage ? ownedBy(name) : isTenant ? mineOrEmail(name, 'tenantEmail') : null;
        case 'invoices':
        case 'payments':
        case 'cashClaims':
        case 'depositSettlements':
        case 'payoutProfiles':
        case 'renewals':
        case 'moveouts':
        case 'announcementAcknowledgments':
          return manage ? ownedBy(name) : isTenant ? mineOnly(name) : null;
        case 'enquiries':
          return manage ? ownedBy(name) : isTenant ? mineOrEmail(name, 'prospectEmail') : null;
        case 'announcements':
          return ownedBy(name);
        case 'agreementTemplates':
          return manage ? ownedBy(name) : null;
        case 'notifications':
          return query(collection(db, name), where('userId', '==', scopeUid));
        case 'communicationLogs':
          return manage && O
            ? query(collection(db, name), or(where('ownerId', '==', O), where('recipientId', '==', scopeUid)))
            : query(collection(db, name), where('recipientId', '==', scopeUid));
        case 'managerPayouts':
          return scopeRole === 'owner'
            ? ownedBy(name)
            : scopeRole === 'manager'
              ? query(collection(db, name), where('managerId', '==', scopeUid))
              : null;
        case 'platformInvoices':
        case 'platformSupport':
          return scopeRole === 'owner' ? query(collection(db, name), where('ownerId', '==', scopeUid)) : null;
        default:
          return collection(db, name);
      }
    };
    const NOOP = () => {};
    const listen = (name: string, next: (s: any) => void, err?: (e: any) => void): (() => void) => {
      const q = scopedQuery(name);
      return q ? onSnapshot(q, next, err) : NOOP;
    };

    const unsubProps = listen('properties', (snap) => {
      const items: MobileProperty[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileProperty));
      setState((prev) => ({ ...prev, properties: items }));
    }, (err) => handleSyncError('properties', err));

    const unsubUnits = listen('units', (snap) => {
      const items: MobileUnit[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileUnit));
      setState((prev) => ({ ...prev, units: items }));
    }, (err) => handleSyncError('units', err));

    const unsubTenants = listen('tenants', (snap) => {
      const items: MobileTenantRecord[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileTenantRecord));
      // Deduplicate by email and unit
      const seenTenantKeys = new Set<string>();
      const dedupedTenants: MobileTenantRecord[] = [];
      items.forEach((t) => {
        const emailKey = t.email ? `email:${t.email.toLowerCase().trim()}` : '';
        const unitKey = t.unit && t.unit !== 'Unassigned' ? `unit:${t.propertyId || ''}_${t.unit.toLowerCase().trim()}` : '';
        const idKey = t.id ? `id:${t.id}` : '';
        if (emailKey && seenTenantKeys.has(emailKey)) return;
        if (unitKey && seenTenantKeys.has(unitKey)) return;
        if (idKey && seenTenantKeys.has(idKey)) return;
        if (emailKey) seenTenantKeys.add(emailKey);
        if (unitKey) seenTenantKeys.add(unitKey);
        if (idKey) seenTenantKeys.add(idKey);
        dedupedTenants.push(t);
      });
      setState((prev) => ({ ...prev, tenants: dedupedTenants }));
    }, (err) => handleSyncError('tenants', err));

    const unsubAgreements = listen('agreements', (snap) => {
      const items: MobileAgreement[] = [];
      snap.forEach((d) => {
        const item = { id: d.id, ...docData(d) } as MobileAgreement;
        if ((item as any).status === 'awaiting_owner_signature') {
          item.status = 'pending_approval';
          if (isFirebaseConfigured) {
            setDoc(doc(db, 'agreements', d.id), { status: 'pending_approval' }, { merge: true }).catch(console.warn);
          }
        }
        items.push(item);
      });

      const terminatedPrevAgIds = new Set<string>();
      const terminatedRenewalKeys = new Set<string>();
      items.forEach((a) => {
        if (a.status === 'terminated') {
          if ((a as any).previousAgreementId) terminatedPrevAgIds.add((a as any).previousAgreementId);
          if ((a as any).isRenewal && a.unit && a.tenantId) {
            terminatedRenewalKeys.add(`${a.propertyId || ''}_${a.unit}_${a.tenantId}`);
          }
        }
      });
      items.forEach((a) => {
        const key = `${a.propertyId || ''}_${a.unit}_${a.tenantId}`;
        if ((terminatedPrevAgIds.has(a.id) || terminatedRenewalKeys.has(key)) && a.status !== 'terminated') {
          a.status = 'terminated';
          a.depositStatus = 'refunded';
          if (isFirebaseConfigured) {
            setDoc(doc(db, 'agreements', a.id), { status: 'terminated', depositStatus: 'refunded' }, { merge: true }).catch(console.warn);
          }
        }
      });

      setState((prev) => ({ ...prev, agreements: items }));
    }, (err) => handleSyncError('agreements', err));

    const unsubTemplates = listen('agreementTemplates', (snap) => {
      const items: MobileAgreementTemplate[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileAgreementTemplate));
      setState((prev) => ({ ...prev, agreementTemplates: items }));
    }, (err) => handleSyncError('agreementTemplates', err));

    const unsubInvoices = listen('invoices', (snap) => {
      const items: MobileInvoice[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileInvoice));
      setState((prev) => ({ ...prev, invoices: items }));
    }, (err) => handleSyncError('invoices', err));

    const unsubPayments = listen('payments', (snap) => {
      const items: MobilePaymentTransaction[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobilePaymentTransaction));
      // Deduplicate by invoiceId and id
      const invoicePayMap = new Map<string, string>();
      const payMap = new Map<string, MobilePaymentTransaction>();
      items.forEach((p) => {
        if (p.invoiceId) {
          const existingId = invoicePayMap.get(p.invoiceId);
          if (existingId && existingId !== p.id) {
            return;
          }
          invoicePayMap.set(p.invoiceId, p.id);
        }
        payMap.set(p.id, p);
      });
      setState((prev) => ({ ...prev, payments: Array.from(payMap.values()) }));
    }, (err) => handleSyncError('payments', err));

    const unsubTickets = listen('tickets', (snap) => {
      const items: MobileTicket[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileTicket));
      setState((prev) => ({ ...prev, tickets: items }));
    }, (err) => handleSyncError('tickets', err));

    const unsubStaff = listen('staff', (snap) => {
      const items: MobileStaffMember[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileStaffMember));
      setState((prev) => ({ ...prev, staff: items }));
    }, (err) => handleSyncError('staff', err));

    const unsubAnnouncements = listen('announcements', (snap) => {
      const items: MobileAnnouncement[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileAnnouncement));
      setState((prev) => {
        const prevAnnMap = new Map((prev.announcements || []).map((a) => [a.id, a]));
        const merged = items.map((fbA) => {
          const prevA = prevAnnMap.get(fbA.id);
          const prevAckBy = prevA?.acknowledgedBy || [];
          const combinedAckBy = Array.from(new Set([...(fbA.acknowledgedBy || []), ...prevAckBy]));
          return { ...fbA, acknowledgedBy: combinedAckBy };
        });
        return { ...prev, announcements: merged };
      });
    }, (err) => handleSyncError('announcements', err));

    const unsubAcks = listen('announcementAcknowledgments', (snap) => {
      const acksByAnnId = new Map<string, string[]>();
      snap.forEach((d) => {
        const data = docData(d);
        if (data && data.announcementId && (data.tenantId || data.tenantEmail)) {
          const list = acksByAnnId.get(data.announcementId) || [];
          if (data.tenantId) list.push(data.tenantId);
          if (data.tenantEmail) list.push(data.tenantEmail.toLowerCase());
          acksByAnnId.set(data.announcementId, list);
        }
      });
      setState((prev) => {
        if (!prev.announcements || prev.announcements.length === 0) return prev;
        let changed = false;
        const merged = prev.announcements.map((ann) => {
          const extraIds = acksByAnnId.get(ann.id) || [];
          if (extraIds.length === 0) return ann;
          const currentAcks = new Set(ann.acknowledgedBy || []);
          let annChanged = false;
          extraIds.forEach((id) => {
            if (!currentAcks.has(id)) {
              currentAcks.add(id);
              annChanged = true;
            }
          });
          if (annChanged) {
            changed = true;
            return { ...ann, acknowledgedBy: Array.from(currentAcks) };
          }
          return ann;
        });
        return changed ? { ...prev, announcements: merged } : prev;
      });
    }, (err) => handleSyncError('announcementAcknowledgments', err));

    const unsubTenancyRequests = listen('tenancyRequests', (snap) => {
      const items: MobileTenancyRequest[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileTenancyRequest));
      setState((prev) => ({
        ...prev,
        tenancyRequests: items
      }));
    }, (err) => handleSyncError('tenancyRequests', err));

    const unsubEnquiries = listen('enquiries', (snap) => {
      const items: MobilePropertyEnquiry[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobilePropertyEnquiry));
      setState((prev) => ({
        ...prev,
        enquiries: items,
      }));
    }, (err) => handleSyncError('enquiries', err));

    const unsubRenewals = listen('renewals', (snap) => {
      const items: MobileRenewalItem[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileRenewalItem));
      const getRenewalTs = (item: MobileRenewalItem) => {
        const t = (item as any).offeredAt || (item as any).ownerApprovedAt || (item as any).tenantSignedAt || (item as any).respondedAt || (item as any).requestedAt;
        return t ? new Date(t).getTime() : 0;
      };
      const map = new Map<string, MobileRenewalItem>();
      items.forEach((r) => {
        const existing = map.get(r.unit);
        if (!existing || getRenewalTs(r) >= getRenewalTs(existing)) {
          map.set(r.unit, r);
        }
      });
      setState((prev) => ({ ...prev, renewals: Array.from(map.values()) }));
    }, (err) => handleSyncError('renewals', err));

    const unsubMoveouts = listen('moveouts', (snap) => {
      const items: MobileMoveOut[] = [];
      snap.forEach((d) => {
        const data = docData(d) as any;
        const normalizedStatus =
          data.status === 'awaiting_tenant_approval' || data.status === 'settlement_pending'
            ? 'refund_scheduled'
            : data.status;
        items.push({ id: d.id, ...data, status: normalizedStatus } as MobileMoveOut);
      });
      setState((prev) => ({ ...prev, moveOuts: items }));
    }, (err) => handleSyncError('moveouts', err));

    const unsubSettlements = listen('depositSettlements', (snap) => {
      const items: MobileDepositSettlement[] = [];
      snap.forEach((d) => {
        const data = docData(d) as any;
        items.push({ id: d.id, ...data } as MobileDepositSettlement);
      });
      setState((prev) => ({ ...prev, depositSettlements: items }));
    }, (err) => handleSyncError('depositSettlements', err));

    const unsubManagers = listen('propertyManagers', (snap) => {
      const items: MobilePropertyManager[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobilePropertyManager));
      setState((prev) => ({ ...prev, propertyManagers: items }));
    }, (err) => handleSyncError('propertyManagers', err));

    const unsubManagerPayouts = listen('managerPayouts', (snap) => {
      const items: MobileManagerPayout[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileManagerPayout));
      setState((prev) => ({ ...prev, managerPayouts: items }));
    }, (err) => handleSyncError('managerPayouts', err));

    const unsubStaffSchedules = listen('staffSchedules', (snap) => {
      const items: MobileStaffScheduleItem[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as unknown as MobileStaffScheduleItem));
      setState((prev) => ({ ...prev, staffSchedules: items }));
    }, (err) => handleSyncError('staffSchedules', err));

    const unsubCashClaims = listen('cashClaims', (snap) => {
      const items: MobileCashHandoverClaim[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileCashHandoverClaim));
      setState((prev) => ({ ...prev, cashClaims: items }));
    }, (err) => handleSyncError('cashClaims', err));


    const unsubNotifications = listen('notifications', (snap) => {
      const items: MobileInAppNotification[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileInAppNotification));
      setState((prev) => ({ ...prev, notifications: items }));
    }, (err) => handleSyncError('notifications', err));

    const unsubPlatformSupport = listen('platformSupport', (snap) => {
      const items: MobilePlatformSupportTicket[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobilePlatformSupportTicket));
      setState((prev) => ({ ...prev, platformSupport: items }));
    }, (err) => handleSyncError('platformSupport', err));

    const unsubPlatformInvoices = listen('platformInvoices', (snap) => {
      const items: MobilePlatformInvoice[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobilePlatformInvoice));
      setState((prev) => ({ ...prev, platformInvoices: items }));
    }, (err) => handleSyncError('platformInvoices', err));

    const unsubPlatformTemplate = onSnapshot(doc(db, 'platformConfig', 'invoiceTemplate'), (snap) => {
      if (snap.exists()) {
        setState((prev) => ({ ...prev, platformInvoiceTemplate: docData(snap) as MobilePlatformInvoiceTemplateConfig }));
      }
    }, (err) => handleSyncError('platformInvoiceTemplate', err));

    const handleOwners = (snap: { forEach: (cb: (d: any) => void) => void }) => {
      const ownerMap: Record<string, MobileOwnerSettings> = {};
      snap.forEach((d) => {
        const data = docData(d);
        ownerMap[d.id] = { id: d.id, ...data } as unknown as MobileOwnerSettings;
        // paymentMethods field on the owner doc (written by web app) is captured here
        if (data.paymentMethods) {
          ownerMap[d.id].paymentMethods = data.paymentMethods as MobilePaymentMethodsConfig;
        }
      });
      setState((prev) => ({
        ...prev,
        ownerSettings: ownerMap,
        // Also update global paymentMethods to reflect the first (or single) owner's configured methods
        // This ensures backward compat with code reading state.paymentMethods directly
        paymentMethods: Object.values(ownerMap)
          .map((s) => s.paymentMethods)
          .find((m) => m && Object.keys(m).length > 0) || prev.paymentMethods,
      }));
    };
    // Owner settings hold gateway secret keys, so only the owner (and superadmin) read them. Residents and team
    // members read ownerPublic/{ownerId}: the same shape with every secret removed, maintained by the server.
    const singleDoc = (snap: any) => ({ forEach: (cb: (d: any) => void) => { if (snap.exists()) cb(snap); } });
    const unsubOwners: () => void = isSA
      ? onSnapshot(collection(db, 'owners'), handleOwners, (err) => handleSyncError('owners', err))
      : scopeRole === 'owner'
        ? onSnapshot(doc(db, 'owners', scopeUid), (snap) => handleOwners(singleDoc(snap)), (err) => handleSyncError('owners', err))
        : O
          ? onSnapshot(doc(db, 'ownerPublic', O), (snap) => handleOwners(singleDoc(snap)), (err) => handleSyncError('owners', err))
          : NOOP;

    // Users this role may see: self always; an owner their whole tree; a manager their residents; everyone else in a
    // tree gets their owner as a key-free profile built from ownerPublic.
    const userParts: Record<string, MobileUserProfile[]> = {};
    const pushUsers = (key: string, items: MobileUserProfile[]) => {
      userParts[key] = items;
      const merged = new Map<string, MobileUserProfile>();
      Object.values(userParts).forEach((l) => l.forEach((u) => merged.set(u.id, u)));
      setState((prev) => ({ ...prev, users: Array.from(merged.values()) }));
    };
    const toUsers = (snap: { forEach: (cb: (d: any) => void) => void }) => {
      const items: MobileUserProfile[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileUserProfile));
      return items;
    };
    const userUnsubs: Array<() => void> = [];
    if (isSA) {
      userUnsubs.push(onSnapshot(collection(db, 'users'), (snap) => pushUsers('all', toUsers(snap)), (err) => handleSyncError('users', err)));
    } else {
      userUnsubs.push(onSnapshot(doc(db, 'users', scopeUid), (snap) => pushUsers('self', snap.exists() ? toUsers(singleDoc(snap)) : []), (err) => handleSyncError('users', err)));
      if (scopeRole === 'owner') {
        userUnsubs.push(onSnapshot(query(collection(db, 'users'), where('ownerId', '==', scopeUid)), (snap) => pushUsers('tree', toUsers(snap)), (err) => handleSyncError('users', err)));
      } else if (scopeRole === 'manager' && O) {
        userUnsubs.push(onSnapshot(query(collection(db, 'users'), where('ownerId', '==', O), where('role', '==', 'tenant')), (snap) => pushUsers('tree', toUsers(snap)), (err) => handleSyncError('users', err)));
      }
      if (scopeRole !== 'owner' && O) {
        userUnsubs.push(onSnapshot(doc(db, 'ownerPublic', O), (snap) => {
          const d: any = snap.exists() ? docData(snap) : null;
          pushUsers('owner', d ? [{
            id: O, role: 'owner', email: d.email || `${O}@owner.invalid`, displayName: d.displayName || 'Property Owner', phone: d.phone || '',
          } as unknown as MobileUserProfile] : []);
        }, (err) => handleSyncError('users', err)));
      }
    }
    const unsubUsers = () => userUnsubs.forEach((f) => f());

    const unsubCommLogs = listen('communicationLogs', (snap) => {
      const items: MobileCommunicationLog[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...docData(d) } as MobileCommunicationLog));
      if (items.length > 0) {
        setState((prev) => ({ ...prev, communicationLogs: items }));
      }
    }, (err) => handleSyncError('communicationLogs', err));

    const unsubComms = onSnapshot(doc(db, 'platformConfig', 'comms'), (snap) => {
      if (snap.exists()) {
        const data = docData(snap);
        if (data && data.commsConfig) {
          setState((prev) => ({
            ...prev,
            commsConfig: {
              ...prev.commsConfig,
              ...data.commsConfig,
            },
          }));
        }
      }
    }, (err) => handleSyncError('commsConfig', err));

    return () => {
      unsubProps();
      unsubUnits();
      unsubTenants();
      unsubAgreements();
      unsubTemplates();
      unsubInvoices();
      unsubPayments();
      unsubTickets();
      unsubStaff();
      unsubAnnouncements();
      unsubAcks();
      unsubTenancyRequests();
      unsubEnquiries();
      unsubRenewals();
      unsubMoveouts();
      unsubSettlements();
      unsubManagers();
      unsubManagerPayouts();
      unsubStaffSchedules();
      unsubCashClaims();
      unsubNotifications();
      unsubPlatformSupport();
      unsubPlatformInvoices();
      unsubPlatformTemplate();
      unsubOwners();
      unsubUsers();
      unsubCommLogs();
      unsubComms();
    };
  }, [isAuthenticated, user?.id, role, (user as any)?.ownerId]);

  // -------------------------------------------------------------
  // REAL-TIME CONCURRENCY & OFFLINE PERSISTENCE (AsyncStorage + localStorage)
  // -------------------------------------------------------------
  useEffect(() => {
    // 1. Native Mobile Storage Hydration (AsyncStorage)
    AsyncStorage.getItem('propithub_state_v2').then((raw) => {
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            setState((prev) => ({
              ...prev,
              renewals: parsed.renewals && parsed.renewals.length > 0 ? parsed.renewals : prev.renewals,
              agreements: parsed.agreements && parsed.agreements.length > 0 ? parsed.agreements : prev.agreements,
              tenants: parsed.tenants && parsed.tenants.length > 0 ? parsed.tenants : prev.tenants,
              units: parsed.units && parsed.units.length > 0 ? parsed.units : prev.units,
            }));
          }
        } catch (_) {}
      }
    }).catch(() => {});

    // 2. Web DOM Storage Hydration & Cross-Tab Sync
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const rawCached = localStorage.getItem('propithub_state_v2');
        if (rawCached) {
          const parsed = JSON.parse(rawCached);
          if (parsed && typeof parsed === 'object') {
            setState((prev) => ({
              ...prev,
              renewals: parsed.renewals && parsed.renewals.length > 0 ? parsed.renewals : prev.renewals,
              agreements: parsed.agreements && parsed.agreements.length > 0 ? parsed.agreements : prev.agreements,
              tenants: parsed.tenants && parsed.tenants.length > 0 ? parsed.tenants : prev.tenants,
              units: parsed.units && parsed.units.length > 0 ? parsed.units : prev.units,
            }));
          }
        }
      } catch (_) {}

      const handleStorageChange = (e: StorageEvent) => {
        if (e.key === 'propithub_state_v2' && e.newValue) {
          try {
            const parsed = JSON.parse(e.newValue);
            if (parsed && typeof parsed === 'object') {
              setState((prev) => ({
                ...prev,
                renewals: parsed.renewals || prev.renewals,
                agreements: parsed.agreements || prev.agreements,
                tenants: parsed.tenants || prev.tenants,
                units: parsed.units || prev.units,
                notifications: parsed.notifications || prev.notifications,
              }));
            }
          } catch (_) {}
        }
      };

      window.addEventListener('storage', handleStorageChange);
      return () => window.removeEventListener('storage', handleStorageChange);
    }
  }, []);

  useEffect(() => {
    const updated = {
      renewals: rawState.renewals,
      agreements: rawState.agreements,
      tenants: rawState.tenants,
      units: rawState.units,
    };
    const serialized = JSON.stringify(updated);

    // Save to native AsyncStorage for instant cold-boot
    AsyncStorage.setItem('propithub_state_v2', serialized).catch(() => {});

    // Save to web localStorage if in browser
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        localStorage.setItem('propithub_state_v2', serialized);
      } catch (_) {}
    }
  }, [rawState.renewals, rawState.agreements, rawState.tenants, rawState.units]);

  // -------------------------------------------------------------
  // AUTOMATED LATE FEE BACKGROUND EVALUATOR
  // -------------------------------------------------------------
  useEffect(() => {
    if (!rawState.invoices || rawState.invoices.length === 0) return;
    const now = new Date();
    let hasUpdates = false;

    const updatedInvoices = rawState.invoices.map((inv) => {
      if (inv.status === 'paid' || inv.status === 'cancelled' || inv.status === 'draft') {
        return inv;
      }

      const ownerSettings = inv.ownerId ? rawState.ownerSettings[inv.ownerId] : undefined;
      const effectiveLateFeeSettings = ownerSettings?.lateFeeConfig || rawState.lateFeeSettings;

      const result = calculateMobileInvoiceLateFee(inv, effectiveLateFeeSettings, now);

      if (result.isOverdue) {
        const newStatus = 'overdue' as const;
        const newFee = result.accruedLateFee;
        const newCalc = result.ruleDescription;
        const newTotal = (inv.amount || 0) + (inv.tax || 0) + (result.isWaived ? 0 : newFee);

        if (
          inv.status !== newStatus ||
          inv.lateFeeApplied !== newFee ||
          inv.total !== newTotal ||
          inv.lateFeeCalculation !== newCalc
        ) {
          hasUpdates = true;
          return {
            ...inv,
            status: newStatus,
            lateFeeApplied: newFee,
            lateFeeCalculation: newCalc,
            total: newTotal,
          };
        }
      }
      return inv;
    });

    if (hasUpdates) {
      setRawState((prev) => ({
        ...prev,
        invoices: updatedInvoices,
      }));
    }
  }, [rawState.invoices.length, rawState.lateFeeSettings, rawState.ownerSettings]);

  // -------------------------------------------------------------
  // SELF-HEALING RECONCILIATION: MOVE-OUTS, AGREEMENTS & VACANCY
  // Mirrors Web AppDataContext lines 1320-1720
  // Concluded move-outs & terminated leases automatically free units
  // to 'vacant', clear tenant assignments, and refresh property occupancy.
  // -------------------------------------------------------------
  useEffect(() => {
    let hasChanges = false;
    const cleanUnitStr = (u?: string) => (u || '').toLowerCase().replace(/^(unit|apt|flat|#)\s*/i, '').trim();

    // 1. Reconcile agreements against concluded move-outs and settlements
    const reconciledAgreements = (rawState.agreements || []).map((a) => {
      const aUnitClean = cleanUnitStr(a.unit);
      const isConcludedMoveout =
        (rawState.moveOuts || []).some((m) => {
          const isDone = m.status === 'refund_completed' || (m as any).status === 'settled' || m.tenantConfirmedReceipt;
          if (!isDone) return false;
          if (m.id === a.id || (m as any).agreementId === a.id || (m as any).leaseAgreementId === a.id) return true;
          const matchesUnit = cleanUnitStr(m.unit) === aUnitClean;
          const matchesTenant = m.tenantId === a.tenantId || m.tenantName === a.tenant;
          const matchesProp = !m.propertyId || !a.propertyId || m.propertyId === a.propertyId;
          if (matchesUnit && matchesTenant && matchesProp) {
            const moTime = new Date((m as any).settledAt || (m as any).updatedAt || m.moveOutDate || (m as any).createdAt || 0).getTime();
            const agTime = new Date(a.createdAt || a.start || 0).getTime();
            if (moTime > 0 && agTime > moTime) {
              return false; // Newer agreement created for re-entry
            }
            return true;
          }
          return false;
        }) ||
        (rawState.depositSettlements || []).some((s) => {
          const isDone = s.status === 'refunded' || s.tenantConfirmedReceipt;
          if (!isDone) return false;
          if (s.agreementId === a.id) return true;
          const matchesUnit = cleanUnitStr(s.unit) === aUnitClean;
          const matchesTenant = s.tenantId === a.tenantId || s.tenantName === a.tenant;
          const matchesProp = !s.propertyId || !a.propertyId || s.propertyId === a.propertyId;
          if (matchesUnit && matchesTenant && matchesProp) {
            const sTime = new Date(s.disbursedAt || (s as any).updatedAt || s.createdAt || 0).getTime();
            const agTime = new Date(a.createdAt || a.start || 0).getTime();
            if (sTime > 0 && agTime > sTime) {
              return false;
            }
            return true;
          }
          return false;
        });

      if (isConcludedMoveout && a.status !== 'terminated' && a.status !== 'cancelled') {
        hasChanges = true;
        const upA: MobileAgreement = { ...a, status: 'terminated' as const };
        if (isFirebaseConfigured) {
          setDoc(doc(db, 'agreements', a.id), { status: 'terminated' }, { merge: true }).catch(console.warn);
        }
        return upA;
      }
      return a;
    });

    // 2. Self-healing: Units whose tenancy concluded or whose agreement is terminated become 'vacant'
    let updatedUnits = rawState.units || [];
    let unitsChanged = false;

    (rawState.units || []).forEach((u) => {
      const uClean = cleanUnitStr(u.unitNumber || u.id);
      const hasPendingOrActiveAgForUnit = reconciledAgreements.some(
        (ag) =>
          cleanUnitStr(ag.unit) === uClean &&
          ag.status !== 'terminated' &&
          ag.status !== 'cancelled' &&
          (!ag.propertyId || !u.propertyId || ag.propertyId === u.propertyId)
      );

      const hasCompletedMoveout = (rawState.moveOuts || []).some(
        (m) =>
          (m.status === 'refund_completed' || (m as any).status === 'settled' || m.tenantConfirmedReceipt) &&
          cleanUnitStr(m.unit) === uClean &&
          (!m.propertyId || !u.propertyId || m.propertyId === u.propertyId)
      );

      const hasTerminatedAgreementOnly =
        reconciledAgreements.some((ag) => cleanUnitStr(ag.unit) === uClean && ag.status === 'terminated') &&
        !reconciledAgreements.some((ag) => cleanUnitStr(ag.unit) === uClean && (ag.status === 'active' || (ag.status as string) === 'signed'));

      const hasPendingOrAcceptedRequest = (rawState.tenancyRequests || []).some(
        (r) =>
          (cleanUnitStr(r.unitNumber) === uClean || r.unitId === u.id) &&
          (r.status === 'pending' || r.status === 'accepted') &&
          (!r.propertyId || !u.propertyId || r.propertyId === u.propertyId) &&
          !((hasCompletedMoveout || hasTerminatedAgreementOnly) && (r.status === 'accepted' || (r as any).status === 'archived'))
      );

      const shouldBeVacant = !hasPendingOrActiveAgForUnit && !hasPendingOrAcceptedRequest && (hasCompletedMoveout || hasTerminatedAgreementOnly);

      if (shouldBeVacant && (u.status !== 'vacant' || u.tenant !== null || u.currentTenantId !== null)) {
        hasChanges = true;
        unitsChanged = true;
        updatedUnits = updatedUnits.map((unit) =>
          unit.id === u.id
            ? { ...unit, status: 'vacant' as const, tenant: null, currentTenantId: null }
            : unit
        );
        if (isFirebaseConfigured) {
          setDoc(doc(db, 'units', u.id), cleanFirestoreObject({
            status: 'vacant',
            tenant: null,
            currentTenantId: null,
          }), { merge: true }).catch(console.warn);
        }
      }
    });

    // 3. Recalculate property occupancies if units changed
    let updatedProperties = rawState.properties || [];
    if (unitsChanged) {
      updatedProperties = (rawState.properties || []).map((p) => {
        const occ = updatedUnits.filter((u) => u.propertyId === p.id && u.status === 'occupied').length;
        if (p.occupied !== occ && isFirebaseConfigured) {
          setDoc(doc(db, 'properties', p.id), { occupied: occ }, { merge: true }).catch(console.warn);
        }
        return { ...p, occupied: occ };
      });
    }

    // 4. Self-healing: Reconcile tenants assigned to vacated units with no active leases
    let updatedTenants = rawState.tenants || [];
    (rawState.tenants || []).forEach((t) => {
      if (t.unit && t.unit !== 'Unassigned' && t.unit !== 'Pending') {
        const tUnitClean = cleanUnitStr(t.unit);
        const hasActiveAg = reconciledAgreements.some(
          (ag) => cleanUnitStr(ag.unit) === tUnitClean && (ag.status === 'active' || (ag.status as string) === 'signed') && (ag.tenantId === t.id || ag.tenant === t.name)
        );
        const hasPendingReq = (rawState.tenancyRequests || []).some(
          (r) => cleanUnitStr(r.unitNumber) === tUnitClean && (r.status === 'pending' || r.status === 'accepted') && (r.tenantId === t.id || (r.tenantEmail && r.tenantEmail.toLowerCase() === t.email?.toLowerCase()))
        );
        if (!hasActiveAg && !hasPendingReq) {
          hasChanges = true;
          updatedTenants = updatedTenants.map((ten) =>
            ten.id === t.id
              ? { ...ten, unit: 'Unassigned', propertyName: 'Unassigned' }
              : ten
          );
          if (isFirebaseConfigured) {
            setDoc(doc(db, 'tenants', t.id), { unit: 'Unassigned', propertyName: 'Unassigned' }, { merge: true }).catch(console.warn);
          }
        }
      }
    });

    if (hasChanges) {
      setRawState((prev) => ({
        ...prev,
        agreements: reconciledAgreements,
        units: updatedUnits,
        properties: updatedProperties,
        tenants: updatedTenants,
      }));
    }
  }, [
    rawState.moveOuts?.length,
    rawState.depositSettlements?.length,
    rawState.agreements?.length,
    rawState.units?.length,
    rawState.tenants?.length,
  ]);

  // -------------------------------------------------------------
  // AUTHORITATIVE ROLE-BASED DATA ISOLATION ENGINE
  // Strict multi-tenant sandboxing for Owner, Tenant, Manager, Staff
  // -------------------------------------------------------------
  const roleScopedState: MobileAppState = useMemo(() => {
    if (!isAuthenticated || !user) {
      return {
        ...rawState,
        properties: [],
        units: [],
        tenants: [],
        agreements: [],
        invoices: [],
        payments: [],
        tickets: [],
        moveOuts: [],
        staff: [],
        propertyManagers: [],
        managerPayouts: [],
        staffSchedules: [],
        notifications: [],
        announcements: [],
        tenancyRequests: [],
        renewals: [],
        cashClaims: [],
        platformSupport: [],
        reviews: [],
        platformInvoices: [],
        communicationLogs: [],
      };
    }

    const currentUserId = user.id;
    const currentUserEmail = (user.email || '').toLowerCase().trim();
    const currentUserName = (user.displayName || '').toLowerCase().trim();
    const currentRole = role || user.role || 'owner';

    // ─── 1. OWNER ROLE ISOLATION ──────────────────────────────────────────
    if (currentRole === 'owner') {
      const myOwnerId = currentUserId;

      const properties = (rawState.properties || []).filter(
        (p) => p.ownerId === myOwnerId
      );
      const myPropertyIds = new Set(properties.map((p) => p.id));

      const units = (rawState.units || []).filter(
        (u) => u.ownerId === myOwnerId || (Boolean(u.propertyId) && myPropertyIds.has(u.propertyId))
      );
      const myUnitIds = new Set(units.map((u) => u.id));
      const myUnitNumbers = new Set(units.map((u) => u.unitNumber?.toLowerCase().trim()).filter(Boolean));

      const tenants = (rawState.tenants || []).filter((t) => {
        if (t.ownerId === myOwnerId) return true;
        if (t.propertyId && myPropertyIds.has(t.propertyId)) return true;
        if (t.unit && (myUnitIds.has(t.unit) || myUnitNumbers.has(t.unit.toLowerCase().trim()))) return true;
        return false;
      });

      const agreements = (rawState.agreements || []).filter((a) => {
        if (a.ownerId === myOwnerId) return true;
        if (a.propertyId && myPropertyIds.has(a.propertyId)) return true;
        return false;
      });

      const invoices = (rawState.invoices || []).filter((inv) => {
        if (inv.ownerId === myOwnerId) return true;
        if (inv.propertyId && myPropertyIds.has(inv.propertyId)) return true;
        return false;
      });

      const payments = (rawState.payments || []).filter((p) => {
        if (p.ownerId === myOwnerId) return true;
        if (p.propertyId && myPropertyIds.has(p.propertyId)) return true;
        if (p.unit && (myUnitIds.has(p.unit) || myUnitNumbers.has(p.unit.toLowerCase().trim()))) return true;
        return false;
      });

      const tickets = (rawState.tickets || []).filter((t) => {
        if (t.ownerId === myOwnerId) return true;
        if (t.propertyId && myPropertyIds.has(t.propertyId)) return true;
        return false;
      });

      const moveOuts = (rawState.moveOuts || []).filter((m) => {
        if (m.ownerId === myOwnerId) return true;
        if (m.propertyId && myPropertyIds.has(m.propertyId)) return true;
        return false;
      });

      const staff = (rawState.staff || []).filter((s) => s.ownerId === myOwnerId);
      const staffIds = new Set(staff.map((s) => s.id));

      const propertyManagers = (rawState.propertyManagers || []).filter((pm) => pm.ownerId === myOwnerId);

      const managerPayouts = (rawState.managerPayouts || []).filter((mp) => mp.ownerId === myOwnerId);

      const staffSchedules = (rawState.staffSchedules || []).filter(
        (sc) => sc.ownerId === myOwnerId || staffIds.has(sc.staffId)
      );

      const tenancyRequests = (rawState.tenancyRequests || []).filter((tr) => {
        if (tr.ownerId === myOwnerId) return true;
        if (tr.propertyId && myPropertyIds.has(tr.propertyId)) return true;
        return false;
      });

      const renewals = (rawState.renewals || []).filter((r) => {
        if (r.ownerId === myOwnerId) return true;
        if (r.propertyId && myPropertyIds.has(r.propertyId)) return true;
        return false;
      });

      const cashClaims = (rawState.cashClaims || []).filter((c) => c.ownerId === myOwnerId);

      const announcements = (rawState.announcements || []).filter(
        (a) => a.ownerId === myOwnerId || a.authorId === myOwnerId
      );

      const notifications = (rawState.notifications || []).filter((n) => {
        if (n.recipientId && n.recipientId === myOwnerId) return true;
        if (n.userId && n.userId === myOwnerId) return true;
        if (n.ownerId && n.ownerId === myOwnerId) return true;
        return false;
      });

      const platformSupport = (rawState.platformSupport || []).filter(
        (ps) => ps.userId === myOwnerId || ps.ownerId === myOwnerId
      );

      const reviews = (rawState.reviews || []).filter(
        (rv) => rv.ownerId === myOwnerId || (Boolean(rv.propertyId) && myPropertyIds.has(rv.propertyId))
      );

      const platformInvoices = (rawState.platformInvoices || []).filter((pi) => pi.ownerId === myOwnerId);

      const communicationLogs = (rawState.communicationLogs || []).filter(
        (cl) => cl.senderId === myOwnerId || cl.recipientId === myOwnerId
      );

      const ownerUsers = (rawState.users || []).filter(
        (u) => u.id === myOwnerId || u.ownerId === myOwnerId
      );

      const enquiries = (rawState.enquiries || []).filter((e) => {
        if (e.ownerId === myOwnerId) return true;
        if (e.propertyId && myPropertyIds.has(e.propertyId)) return true;
        return false;
      });

      return {
        ...rawState,
        properties,
        units,
        tenants,
        agreements,
        invoices,
        payments,
        tickets,
        moveOuts,
        staff,
        propertyManagers,
        managerPayouts,
        staffSchedules,
        tenancyRequests,
        renewals,
        cashClaims,
        announcements,
        notifications,
        platformSupport,
        reviews,
        platformInvoices,
        communicationLogs,
        enquiries,
        users: ownerUsers,
      };
    }

    // ─── 2. TENANT ROLE ISOLATION ─────────────────────────────────────────
    if (currentRole === 'tenant') {
      const myTenantUserId = currentUserId;

      const tenants = (rawState.tenants || []).filter((t) => {
        if (t.id === myTenantUserId || (t as any).userId === myTenantUserId) return true;
        if (currentUserEmail && t.email?.toLowerCase().trim() === currentUserEmail) return true;
        return false;
      });
      const myTenantIds = new Set(tenants.map((t) => t.id));
      myTenantIds.add(myTenantUserId);

      const agreements = (rawState.agreements || []).filter((a) => {
        if (myTenantIds.has(a.tenantId)) return true;
        if (currentUserEmail && a.tenantEmail?.toLowerCase().trim() === currentUserEmail) return true;
        return false;
      });

      const tenantPropertyIds = new Set<string>();
      const tenantPropertyUnitKeys = new Set<string>(); // `${propertyId}:${unitString.toLowerCase()}`
      const tenantDirectUnitIds = new Set<string>();
      const tenantOwnerIds = new Set<string>();
      const activeTenantPropertyIds = new Set<string>();
      const activeTenantOwnerIds = new Set<string>();

      agreements.forEach((a) => {
        if (a.propertyId) {
          tenantPropertyIds.add(a.propertyId);
          if (a.unit) tenantPropertyUnitKeys.add(`${a.propertyId}:${a.unit.toLowerCase().trim()}`);
          if (a.unitId) {
            tenantDirectUnitIds.add(a.unitId);
            tenantPropertyUnitKeys.add(`${a.propertyId}:${a.unitId.toLowerCase().trim()}`);
          }
        }
        if (a.ownerId) tenantOwnerIds.add(a.ownerId);

        const isActiveAg =
          a.status === 'active' ||
          (a.status as string) === 'signed' ||
          (a.status !== 'terminated' && a.status !== 'cancelled' && a.status !== 'rejected' && a.status !== 'draft');
        if (isActiveAg) {
          if (a.propertyId) activeTenantPropertyIds.add(a.propertyId);
          if (a.ownerId) activeTenantOwnerIds.add(a.ownerId);
          const p = (rawState.properties || []).find((prop) => prop.id === a.propertyId);
          if (p?.ownerId) activeTenantOwnerIds.add(p.ownerId);
        }
      });

      tenants.forEach((t) => {
        if (t.propertyId) {
          const hasActivePresence =
            agreements.some((a) => a.propertyId === t.propertyId && a.status !== 'terminated' && a.status !== 'cancelled' && a.status !== 'rejected') ||
            (rawState.units || []).some((u) => u.propertyId === t.propertyId && u.status === 'occupied' && (u.currentTenantId === myTenantUserId || (currentUserEmail && u.tenant?.toLowerCase().trim() === currentUserEmail))) ||
            (rawState.tenancyRequests || []).some((tr) => tr.propertyId === t.propertyId && tr.status === 'accepted' && ((tr.tenantId && myTenantIds.has(tr.tenantId)) || (currentUserEmail && tr.tenantEmail?.toLowerCase().trim() === currentUserEmail)));

          if (hasActivePresence) {
            tenantPropertyIds.add(t.propertyId);
            activeTenantPropertyIds.add(t.propertyId);
            if (t.unit && t.unit !== 'Unassigned' && t.unit !== 'Pending') {
              tenantPropertyUnitKeys.add(`${t.propertyId}:${t.unit.toLowerCase().trim()}`);
            }
            (t.unitsRented || []).forEach((u) => {
              if (u) tenantPropertyUnitKeys.add(`${t.propertyId}:${u.toLowerCase().trim()}`);
            });
            if (t.ownerId) {
              tenantOwnerIds.add(t.ownerId);
              activeTenantOwnerIds.add(t.ownerId);
            }
          }
        }
      });

      const tenantAssignedUnits = (rawState.units || []).filter((u) => {
        if (u.currentTenantId === myTenantUserId) return true;
        if (tenantDirectUnitIds.has(u.id)) return true;
        if (agreements.some((a) => (a.unitId === u.id || a.unit === u.unitNumber) && a.propertyId === u.propertyId)) return true;
        if (currentUserEmail && u.tenant?.toLowerCase().trim() === currentUserEmail && (!u.propertyId || tenantPropertyIds.has(u.propertyId))) return true;
        if (u.propertyId && (tenantPropertyUnitKeys.has(`${u.propertyId}:${u.id.toLowerCase().trim()}`) || (u.unitNumber && tenantPropertyUnitKeys.has(`${u.propertyId}:${u.unitNumber.toLowerCase().trim()}`)))) return true;
        return false;
      });
      tenantAssignedUnits.forEach((u) => {
        if (u.propertyId) tenantPropertyIds.add(u.propertyId);
        if (u.ownerId) tenantOwnerIds.add(u.ownerId);
        const p = (rawState.properties || []).find((prop) => prop.id === u.propertyId);
        if (p?.ownerId) tenantOwnerIds.add(p.ownerId);

        if (u.status === 'occupied') {
          if (u.propertyId) activeTenantPropertyIds.add(u.propertyId);
          if (u.ownerId) activeTenantOwnerIds.add(u.ownerId);
          if (p?.ownerId) activeTenantOwnerIds.add(p.ownerId);
        }
      });

      const invitedPropertyIds = new Set<string>();
      const invitedUnitKeys = new Set<string>();
      (rawState.tenancyRequests || []).forEach((tr) => {
        const isMe = (tr.tenantId && myTenantIds.has(tr.tenantId)) || (currentUserEmail && tr.tenantEmail?.toLowerCase().trim() === currentUserEmail);
        if (isMe && (tr.status === 'pending' || tr.status === 'accepted')) {
          if (tr.propertyId) invitedPropertyIds.add(tr.propertyId);
          if (tr.unitId) invitedUnitKeys.add(tr.unitId.toLowerCase().trim());
          if (tr.unitNumber) invitedUnitKeys.add(`${tr.propertyId || ''}:${tr.unitNumber.toLowerCase().trim()}`);
        }
        if (isMe && tr.status === 'accepted') {
          if (tr.ownerId) {
            tenantOwnerIds.add(tr.ownerId);
            activeTenantOwnerIds.add(tr.ownerId);
          }
          if (tr.propertyId) {
            tenantPropertyIds.add(tr.propertyId);
            activeTenantPropertyIds.add(tr.propertyId);
          }
        }
      });

      const tenantAssignedUnitIds = new Set(tenantAssignedUnits.map((u) => u.id));
      const units = (rawState.units || []).filter((u) => {
        if (tenantAssignedUnitIds.has(u.id)) return true;
        // Include units from pending/accepted tenancy invitations so tenant can review unit details & photos
        if (invitedUnitKeys.has(u.id.toLowerCase().trim())) return true;
        if (u.unitNumber && invitedUnitKeys.has(`${u.propertyId || ''}:${u.unitNumber.toLowerCase().trim()}`)) return true;
        // Include publicly listed vacant units so Tenant Find a Home works 1-to-1 with Web
        if ((u.status === 'vacant' || !u.status) && (u.isListedPublicly === true || u.isListedPublicly === undefined)) return true;
        return false;
      });

      const publicOrVisiblePropertyIds = new Set<string>([...tenantPropertyIds, ...invitedPropertyIds]);
      units.forEach((u) => {
        if (u.propertyId) publicOrVisiblePropertyIds.add(u.propertyId);
      });

      const properties = (rawState.properties || []).filter((p) =>
        publicOrVisiblePropertyIds.has(p.id) ||
        units.some((u) => u.propertyName && p.name && u.propertyName.trim().toLowerCase() === p.name.trim().toLowerCase())
      );

      const invoices = (rawState.invoices || []).filter((inv) => {
        // Strict property scoping: Reject invoices belonging to foreign properties
        if (inv.propertyId && !tenantPropertyIds.has(inv.propertyId)) return false;
        // Foreign tenant isolation
        if (inv.tenantId && !myTenantIds.has(inv.tenantId)) return false;

        if (inv.tenantId && myTenantIds.has(inv.tenantId)) return true;
        if (inv.leaseAgreementId && agreements.some((a) => a.id === inv.leaseAgreementId)) return true;
        if (inv.agreementId && agreements.some((a) => a.id === inv.agreementId)) return true;
        if (currentUserEmail && inv.tenantEmail?.toLowerCase().trim() === currentUserEmail && inv.propertyId && tenantPropertyIds.has(inv.propertyId)) return true;
        if (inv.unitId && tenantDirectUnitIds.has(inv.unitId)) return true;
        if (inv.unit && inv.propertyId && tenantPropertyUnitKeys.has(`${inv.propertyId}:${inv.unit.toLowerCase().trim()}`)) return true;
        return false;
      });

      const payments = (rawState.payments || []).filter((p) => {
        // Strict property scoping: Reject payments belonging to foreign properties
        if (p.propertyId && !tenantPropertyIds.has(p.propertyId)) return false;
        // Foreign tenant isolation
        if (p.tenantId && !myTenantIds.has(p.tenantId)) return false;

        if (p.tenantId && myTenantIds.has(p.tenantId)) return true;
        if (p.invoiceId && invoices.some((i) => i.id === p.invoiceId)) return true;
        if (p.agreementId && agreements.some((a) => a.id === p.agreementId)) return true;
        if (currentUserEmail && (p as any).tenantEmail?.toLowerCase().trim() === currentUserEmail && p.propertyId && tenantPropertyIds.has(p.propertyId)) return true;
        if (p.unitId && tenantDirectUnitIds.has(p.unitId)) return true;
        if (p.unit && p.propertyId && tenantPropertyUnitKeys.has(`${p.propertyId}:${p.unit.toLowerCase().trim()}`)) return true;
        return false;
      });

      const tickets = (rawState.tickets || []).filter((t) => {
        if (t.tenantId && myTenantIds.has(t.tenantId)) return true;
        if (currentUserEmail && (t.tenantEmail?.toLowerCase().trim() === currentUserEmail || t.tenant?.toLowerCase().trim() === currentUserEmail) && (!t.propertyId || tenantPropertyIds.has(t.propertyId))) return true;
        if (t.unitId && tenantDirectUnitIds.has(t.unitId)) return true;
        if (t.unit && t.propertyId && tenantPropertyUnitKeys.has(`${t.propertyId}:${t.unit.toLowerCase().trim()}`)) return true;
        return false;
      });

      const moveOuts = (rawState.moveOuts || []).filter((m) => {
        if (m.tenantId && myTenantIds.has(m.tenantId)) return true;
        if (m.agreementId && agreements.some((a) => a.id === m.agreementId)) return true;
        if (currentUserEmail && (m.tenantEmail?.toLowerCase().trim() === currentUserEmail || m.tenantName?.toLowerCase().trim() === currentUserEmail) && (!m.propertyId || tenantPropertyIds.has(m.propertyId))) return true;
        if (m.unitId && tenantDirectUnitIds.has(m.unitId)) return true;
        if (m.unit && m.propertyId && tenantPropertyUnitKeys.has(`${m.propertyId}:${m.unit.toLowerCase().trim()}`)) return true;
        return false;
      });

      const cashClaims = (rawState.cashClaims || []).filter((c) => {
        if (c.tenantId && myTenantIds.has(c.tenantId)) return true;
        if (c.claimedBy === myTenantUserId) return true;
        return false;
      });

      const tenancyRequests = (rawState.tenancyRequests || []).filter((tr) => {
        if (tr.tenantId && myTenantIds.has(tr.tenantId)) return true;
        if (currentUserEmail && tr.tenantEmail?.toLowerCase().trim() === currentUserEmail) return true;
        return false;
      });

      const tenantUnitIdentifiers = new Set<string>();
      tenantAssignedUnits.forEach((u) => {
        if (u.id) tenantUnitIdentifiers.add(u.id.toLowerCase().trim());
        if (u.unitNumber) tenantUnitIdentifiers.add(u.unitNumber.toLowerCase().trim());
      });
      agreements.forEach((a) => {
        if (a.unit) tenantUnitIdentifiers.add(a.unit.toLowerCase().trim());
        if (a.unitId) tenantUnitIdentifiers.add(a.unitId.toLowerCase().trim());
      });

      const renewals = (rawState.renewals || []).filter((r) => {
        if (r.tenantId && myTenantIds.has(r.tenantId)) return true;
        if (r.unit && tenantUnitIdentifiers.has(r.unit.toLowerCase().trim())) return true;
        return false;
      });

      const announcements = (rawState.announcements || []).filter((a) => {
        if (a.status !== 'published') return false;
        const targetRoles = (a as any).targetScope?.targetRoles || a.targetRoles || ['tenant'];
        if (!targetRoles.includes('tenant')) return false;

        const isSystem = (a.category as string) === 'system' || a.ownerId === 'system' || a.ownerId === 'superadmin';
        // Strict Owner & Residency Isolation:
        // Platform-wide system announcements can be seen by any tenant.
        // Landlord announcements require the tenant to have an active residency and match the landlord ID.
        if (!isSystem) {
          if (activeTenantPropertyIds.size === 0) return false;
          if (!a.ownerId || !activeTenantOwnerIds.has(a.ownerId)) return false;
        }

        const targetScope = (a as any).targetScope;
        if (targetScope?.mode === 'specific_people' || (targetScope?.targetUserIds && targetScope.targetUserIds.length > 0)) {
          const targets = targetScope.targetUserIds || [];
          const isTargeted = targets.some((tid: string) => myTenantIds.has(tid) || tid === myTenantUserId);
          if (!isTargeted) return false;
        }

        // Collect all explicit property IDs targeted by this announcement
        const targetPropIds = new Set<string>();
        if (Array.isArray(targetScope?.propertyIds)) {
          targetScope.propertyIds.forEach((pid: string) => pid && targetPropIds.add(pid));
        }
        if (a.propertyId && a.propertyId !== 'all') {
          targetPropIds.add(a.propertyId);
        }

        // Strict Property Isolation:
        // If specific properties are targeted, tenant MUST reside in at least one of those exact property IDs
        if (targetPropIds.size > 0) {
          return Array.from(targetPropIds).some((pId) => activeTenantPropertyIds.has(pId));
        }

        // Broadcast to all properties of this owner:
        // Only visible if owner explicitly enabled allProperties and tenant actively resides in this owner's portfolio
        const isAllProperties = Boolean(targetScope?.allProperties || (!a.propertyId && (!targetScope?.propertyIds || targetScope.propertyIds.length === 0)));
        if (isAllProperties) {
          return activeTenantPropertyIds.size > 0 && activeTenantOwnerIds.has(a.ownerId);
        }

        return false;
      });

      const notifications = (rawState.notifications || []).filter((n) => {
        if (n.recipientId && n.recipientId === myTenantUserId) return true;
        if (n.userId && n.userId === myTenantUserId) return true;
        return false;
      });

      const reviews = (rawState.reviews || []).filter((rv) => {
        if (rv.tenantId && myTenantIds.has(rv.tenantId)) return true;
        if (rv.propertyId && publicOrVisiblePropertyIds.has(rv.propertyId)) return true;
        if (rv.ownerId && tenantOwnerIds.has(rv.ownerId)) return true;
        return true;
      });

      const enquiries = (rawState.enquiries || []).filter((e) => {
        if (e.tenantId && (myTenantIds.has(e.tenantId) || e.tenantId === myTenantUserId)) return true;
        if (currentUserEmail && e.prospectEmail?.toLowerCase().trim() === currentUserEmail) return true;
        return false;
      });

      return {
        ...rawState,
        properties,
        units,
        tenants,
        agreements,
        invoices,
        payments,
        tickets,
        moveOuts,
        staff: [],
        propertyManagers: [],
        managerPayouts: [],
        staffSchedules: [],
        tenancyRequests,
        renewals,
        cashClaims,
        announcements,
        notifications,
        platformSupport: (rawState.platformSupport || []).filter((ps) => ps.userId === myTenantUserId),
        reviews,
        communicationLogs: (rawState.communicationLogs || []).filter((cl) => cl.recipientId === myTenantUserId),
        enquiries,
      };
    }

    // ─── 3. MANAGER ROLE ISOLATION ────────────────────────────────────────
    if (currentRole === 'manager') {
      const managerRecord = (rawState.propertyManagers || []).find(
        (m) =>
          (currentUserId && String(m.id) === currentUserId) ||
          (currentUserEmail && m.email?.toLowerCase().trim() === currentUserEmail)
      );
      const assignedPropertyId =
        (user as any)?.propertyId ||
        (user as any)?.assignedPropertyId ||
        managerRecord?.propertyId ||
        '';
      const assignedPropsList: string[] = [
        ...((user?.assignedProperties as string[]) || []),
        ...((managerRecord?.assignedProperties as string[]) || []),
        ...(assignedPropertyId ? [assignedPropertyId] : []),
      ];
      const effectiveOwnerId =
        user.ownerId && user.ownerId !== currentUserId
          ? user.ownerId
          : managerRecord?.ownerId || '';

      const properties = (rawState.properties || []).filter((p) => {
        if (p.assignedManagerId === currentUserId || (p as any).managerId === currentUserId) return true;
        if (assignedPropsList.includes(p.id)) return true;
        if (assignedPropertyId && p.id === assignedPropertyId) return true;
        if (effectiveOwnerId && p.ownerId === effectiveOwnerId) {
          if (assignedPropsList.length === 0 && !assignedPropertyId) return true;
          if (assignedPropsList.includes(p.id)) return true;
        }
        return false;
      });
      const myPropertyIds = new Set(properties.map((p) => p.id));

      const units = (rawState.units || []).filter((u) => u.propertyId && myPropertyIds.has(u.propertyId));
      const tenants = (rawState.tenants || []).filter((t) => t.propertyId && myPropertyIds.has(t.propertyId));
      const agreements = (rawState.agreements || []).filter((a) => a.propertyId && myPropertyIds.has(a.propertyId));
      const invoices = (rawState.invoices || []).filter((inv) => inv.propertyId && myPropertyIds.has(inv.propertyId));
      const payments = (rawState.payments || []).filter((p) => p.propertyId && myPropertyIds.has(p.propertyId));
      const tickets = (rawState.tickets || []).filter((t) => t.propertyId && myPropertyIds.has(t.propertyId));
      const moveOuts = (rawState.moveOuts || []).filter((m) => m.propertyId && myPropertyIds.has(m.propertyId));
      const staff = (rawState.staff || []).filter((s) => effectiveOwnerId && s.ownerId === effectiveOwnerId);
      const managerPayouts = (rawState.managerPayouts || []).filter(
        (mp) => mp.managerId === currentUserId || (effectiveOwnerId && mp.ownerId === effectiveOwnerId)
      );
      const staffSchedules = (rawState.staffSchedules || []).filter((sc) => effectiveOwnerId && sc.ownerId === effectiveOwnerId);
      const tenancyRequests = (rawState.tenancyRequests || []).filter((tr) => tr.propertyId && myPropertyIds.has(tr.propertyId));
      const renewals = (rawState.renewals || []).filter((r) => r.propertyId && myPropertyIds.has(r.propertyId));
      const cashClaims = (rawState.cashClaims || []).filter((c) => effectiveOwnerId && c.ownerId === effectiveOwnerId);
      const managerOwnerIds = new Set<string>();
      if (effectiveOwnerId) managerOwnerIds.add(effectiveOwnerId);
      if (user.ownerId) managerOwnerIds.add(user.ownerId);
      properties.forEach((p) => { if (p.ownerId) managerOwnerIds.add(p.ownerId); });

      const announcements = (rawState.announcements || []).filter((a) => {
        if (a.status !== 'published') return false;
        const targetRoles = (a.targetRoles || (a as any).targetScope?.targetRoles || []);
        if (targetRoles.length > 0 && !targetRoles.includes('manager')) return false;

        const isSystem = a.ownerId === 'system' || a.ownerId === 'superadmin' || ((a as any).category as string) === 'system';
        // Strict landlord isolation: Block if manager has no owner association or if announcement belongs to another landlord
        if (!isSystem && (managerOwnerIds.size === 0 || !managerOwnerIds.has(a.ownerId))) {
          return false;
        }

        // Targeted people check
        const targetScope = (a as any).targetScope;
        if (targetScope?.mode === 'specific_people' || (targetScope?.targetUserIds && targetScope.targetUserIds.length > 0)) {
          const targets = targetScope.targetUserIds || [];
          if (!targets.includes(currentUserId)) return false;
        }

        // Property-level scoping check
        if (targetScope && !targetScope.allProperties && targetScope.propertyIds && targetScope.propertyIds.length > 0) {
          if (myPropertyIds.size > 0 && !targetScope.propertyIds.some((pId: string) => myPropertyIds.has(pId))) {
            return false;
          }
        }

        return true;
      });
      const notifications = (rawState.notifications || []).filter(
        (n) => n.recipientId === currentUserId || n.userId === currentUserId || (effectiveOwnerId && n.ownerId === effectiveOwnerId && (!n.recipientId || n.recipientRole === 'manager'))
      );

      const enquiries = (rawState.enquiries || []).filter((e) => {
        if (e.managerId && e.managerId === currentUserId) return true;
        if (effectiveOwnerId && e.ownerId === effectiveOwnerId) return true;
        if (e.propertyId && myPropertyIds.has(e.propertyId)) return true;
        return false;
      });

      return {
        ...rawState,
        properties,
        units,
        tenants,
        agreements,
        invoices,
        payments,
        tickets,
        moveOuts,
        staff,
        propertyManagers: (rawState.propertyManagers || []).filter(
          (pm) => pm.id === currentUserId || (effectiveOwnerId && pm.ownerId === effectiveOwnerId)
        ),
        managerPayouts,
        staffSchedules,
        tenancyRequests,
        renewals,
        cashClaims,
        announcements,
        notifications,
        platformSupport: (rawState.platformSupport || []).filter((ps) => ps.userId === currentUserId),
        reviews: (rawState.reviews || []).filter((rv) => rv.propertyId && myPropertyIds.has(rv.propertyId)),
        communicationLogs: (rawState.communicationLogs || []).filter(
          (cl) => cl.senderId === currentUserId || cl.recipientId === currentUserId
        ),
        enquiries,
      };
    }

    // ─── 4. STAFF ROLE ISOLATION ──────────────────────────────────────────
    if (currentRole === 'staff') {
      const staffOwnerId = user.ownerId || '';
      const tickets = (rawState.tickets || []).filter((t) => {
        if (t.assignedStaffId === currentUserId) return true;
        if (currentUserName && t.assignedStaffName?.toLowerCase().includes(currentUserName)) return true;
        if (staffOwnerId && t.ownerId === staffOwnerId && (t.status === 'open' || t.status === 'assigned' || t.status === 'in_progress')) return true;
        return false;
      });

      const staffTicketPropIds = new Set(tickets.map((t) => t.propertyId).filter(Boolean));
      const properties = (rawState.properties || []).filter((p) => {
        if (staffOwnerId && p.ownerId === staffOwnerId) return true;
        if (staffTicketPropIds.has(p.id)) return true;
        return false;
      });
      const myPropertyIds = new Set(properties.map((p) => p.id));

      const units = (rawState.units || []).filter((u) => u.propertyId && myPropertyIds.has(u.propertyId));
      const staffMember = (rawState.staff || []).filter(
        (s) => s.id === currentUserId || (currentUserEmail && s.email?.toLowerCase().trim() === currentUserEmail)
      );
      const staffSchedules = (rawState.staffSchedules || []).filter((sc) => sc.staffId === currentUserId);
      const announcements = (rawState.announcements || []).filter((a) => {
        if (a.status !== 'published') return false;
        const targetRoles = (a.targetRoles || (a as any).targetScope?.targetRoles || []);
        if (targetRoles.length > 0 && !targetRoles.includes('staff') && !targetRoles.includes('manager')) return false;

        const isSystem = a.ownerId === 'system' || a.ownerId === 'superadmin' || ((a as any).category as string) === 'system';
        // Strict landlord isolation: staff must have an owner associated and it must match
        if (!isSystem && (!staffOwnerId || a.ownerId !== staffOwnerId)) {
          return false;
        }

        // Specific people targeting check
        const targetScope = (a as any).targetScope;
        if (targetScope?.mode === 'specific_people' || (targetScope?.targetUserIds && targetScope.targetUserIds.length > 0)) {
          const targets = targetScope.targetUserIds || [];
          if (!targets.includes(currentUserId)) return false;
        }

        // Property-level scoping check
        if (targetScope && !targetScope.allProperties && targetScope.propertyIds && targetScope.propertyIds.length > 0) {
          if (myPropertyIds.size > 0 && !targetScope.propertyIds.some((pId: string) => myPropertyIds.has(pId))) {
            return false;
          }
        }

        return true;
      });
      const notifications = (rawState.notifications || []).filter(
        (n) => n.recipientId === currentUserId || n.userId === currentUserId
      );

      return {
        ...rawState,
        properties,
        units,
        tenants: [],
        agreements: [],
        invoices: [],
        payments: [],
        tickets,
        moveOuts: [],
        staff: staffMember,
        propertyManagers: [],
        managerPayouts: [],
        staffSchedules,
        tenancyRequests: [],
        renewals: [],
        cashClaims: [],
        announcements,
        notifications,
        platformSupport: (rawState.platformSupport || []).filter((ps) => ps.userId === currentUserId),
        reviews: [],
        communicationLogs: [],
      };
    }

    return rawState;
  }, [rawState, user, role, isAuthenticated]);

  // Single source of truth: derive unit status, property occupancy, tenant assignment,
  // agreements, invoices and payments from agreements / requests / move-outs (identical rules to web)
  // so stale stored fields or duplicate transactions never leak into screens.
  const reconciled = useMemo(
    () => {
      const settledDepositMoveouts = (roleScopedState.depositSettlements || [])
        .filter((s: any) => s.status === 'refunded' || s.tenantConfirmedReceipt)
        .map((s: any) => ({
          id: s.id,
          agreementId: s.agreementId,
          unit: s.unit,
          propertyId: s.propertyId,
          tenantId: s.tenantId,
          tenant: s.tenantName,
          status: 'refund_completed',
          settledAt: s.disbursedAt || s.updatedAt || s.createdAt,
          tenantConfirmedReceipt: true,
        }));
      const allMoveOuts = [...(roleScopedState.moveOuts || []), ...settledDepositMoveouts];

      return reconcilePortfolio({
        units: roleScopedState.units || [],
        properties: roleScopedState.properties || [],
        tenants: roleScopedState.tenants || [],
        agreements: roleScopedState.agreements || [],
        invoices: roleScopedState.invoices || [],
        payments: roleScopedState.payments || [],
        tenancyRequests: roleScopedState.tenancyRequests || [],
        moveOuts: allMoveOuts,
      });
    },
    [roleScopedState]
  );
  const state: MobileAppState = useMemo(
    () => ({
      ...roleScopedState,
      units: reconciled.units,
      properties: reconciled.properties,
      tenants: reconciled.tenants,
      agreements: reconciled.agreements,
      invoices: reconciled.invoices,
      payments: reconciled.payments,
    }),
    [roleScopedState, reconciled]
  );

  // Persist reconciled records (owner/manager only) so the database converges too. Failures are logged.
  const persistedKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isFirebaseConfigured || !isAuthenticated || !user) return;
    const activeRole = role || user.role;
    if (activeRole !== 'owner' && activeRole !== 'manager') return;
    const jobs: Array<{ key: string; col: string; id: string; data: Record<string, any> }> = [];
    reconciled.changedAgreements?.forEach((a: any) =>
      jobs.push({ key: `a:${a.id}:terminated`, col: 'agreements', id: a.id, data: { status: 'terminated', depositStatus: 'refunded' } })
    );
    reconciled.changedUnits.forEach((u: any) =>
      jobs.push({ key: `u:${u.id}:vacant`, col: 'units', id: u.id, data: { status: 'vacant', tenant: null, currentTenantId: null } })
    );
    reconciled.changedProperties.forEach((p: any) =>
      jobs.push({ key: `p:${p.id}:${p.occupied}`, col: 'properties', id: p.id, data: { occupied: p.occupied } })
    );
    reconciled.changedTenants.forEach((t: any) =>
      jobs.push({ key: `t:${t.id}:unassigned`, col: 'tenants', id: t.id, data: { unit: 'Unassigned', rent: 0, deposit: 0 } })
    );
    reconciled.changedInvoices?.forEach((inv: any) =>
      jobs.push({ key: `i:${inv.id}:void`, col: 'invoices', id: inv.id, data: { status: 'void', notes: inv.notes } })
    );

    jobs.forEach((job) => {
      if (persistedKeysRef.current.has(job.key)) return;
      persistedKeysRef.current.add(job.key);
      setDoc(doc(db, job.col, job.id), job.data, { merge: true }).catch((err) => {
        persistedKeysRef.current.delete(job.key);
        console.error(`[Reconcile] Failed to persist ${job.col}/${job.id}:`, err);
      });
    });

    // Delete duplicate / voided payment records
    reconciled.deletedPaymentIds?.forEach((payId: string) => {
      const delKey = `del:p:${payId}`;
      if (persistedKeysRef.current.has(delKey)) return;
      persistedKeysRef.current.add(delKey);
      deleteDoc(doc(db, 'payments', payId)).catch((err) => {
        persistedKeysRef.current.delete(delKey);
        console.error(`[Reconcile] Failed to delete duplicate payment ${payId}:`, err);
      });
    });
  }, [reconciled, isAuthenticated, user, role]);

  // Dynamic Plan limits (Growth Tier default: Max 10 properties, Max 25 units)
  const [planConfig, setPlanConfig] = useState<Partial<MobilePlanUsage>>({
    tier: 'growth',
    maxProperties: 10,
    maxUnits: 25,
    planName: 'Growth Plan',
  });

  const maxProperties = planConfig.maxProperties || planConfig.propertiesMax || 10;
  const maxUnits = planConfig.maxUnits || planConfig.unitsMax || 25;
  const planUsage: MobilePlanUsage = {
    planName: planConfig.planName || 'Growth Plan',
    tier: planConfig.tier || 'growth',
    propertiesUsed: state.properties.length,
    propertiesMax: maxProperties,
    maxProperties,
    unitsUsed: state.units.length,
    unitsMax: maxUnits,
    maxUnits,
    isPropertyLimitReached: state.properties.length >= maxProperties,
    isUnitLimitReached: state.units.length >= maxUnits,
  };

  const saveProperty = (prop: MobileProperty, newUnits?: MobileUnit[]) => {
    const ownerIdToSet = prop.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const propToSave: MobileProperty = { ...prop, ownerId: ownerIdToSet };
    const unitsToSave = newUnits?.map((u) => ({
      ...u,
      ownerId: u.ownerId || ownerIdToSet,
      propertyId: u.propertyId || prop.id,
    }));

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'properties', propToSave.id), propToSave, { merge: true }).catch(console.warn);
      if (unitsToSave && unitsToSave.length > 0) {
        unitsToSave.forEach((u) => setDoc(doc(db, 'units', u.id), u, { merge: true }).catch(console.warn));
      }
    }
    setState((prev) => {
      const exists = prev.properties.some((p) => p.id === propToSave.id);
      const updatedProps = exists
        ? prev.properties.map((p) => (p.id === propToSave.id ? propToSave : p))
        : [propToSave, ...prev.properties];

      let updatedUnits = [...prev.units];
      if (unitsToSave && unitsToSave.length > 0) {
        const filtered = prev.units.filter((u) => u.propertyId !== propToSave.id);
        updatedUnits = [...filtered, ...unitsToSave];
      }

      const newNotif: MobileInAppNotification = {
        id: `notif-${Date.now()}`,
        title: `Property Published: ${propToSave.name}`,
        body: `Successfully configured with ${unitsToSave ? unitsToSave.length : propToSave.unitCount} units in your portfolio.`,
        category: 'system',
        isRead: false,
        createdAt: new Date().toISOString(),
        relatedEntityId: propToSave.id,
        recipientId: user?.id,
        ownerId: ownerIdToSet,
      };

      return {
        ...prev,
        properties: updatedProps,
        units: updatedUnits,
        notifications: [newNotif, ...prev.notifications],
      };
    });
  };

  const saveUnit = (unit: MobileUnit) => {
    const ownerIdToSet = unit.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const unitToSave: MobileUnit = { ...unit, ownerId: ownerIdToSet };

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'units', unitToSave.id), unitToSave, { merge: true }).catch(console.warn);
    }
    setState((prev) => {
      const exists = prev.units.some((u) => u.id === unitToSave.id);
      const updatedUnits = exists
        ? prev.units.map((u) => (u.id === unitToSave.id ? unitToSave : u))
        : [unitToSave, ...prev.units];

      const updatedProps = prev.properties.map((p) => {
        if (p.id === unitToSave.propertyId) {
          const propUnits = updatedUnits.filter((u) => u.propertyId === p.id);
          const occupied = propUnits.filter((u) => u.status === 'occupied').length;
          return { ...p, unitCount: propUnits.length, occupied };
        }
        return p;
      });

      return {
        ...prev,
        properties: updatedProps,
        units: updatedUnits,
      };
    });
  };

  const deleteUnit = (unitId: string) => {
    if (isFirebaseConfigured) {
      deleteDoc(doc(db, 'units', unitId)).catch(console.warn);
    }
    setState((prev) => {
      const target = prev.units.find((u) => u.id === unitId);
      if (!target) return prev;
      const updatedUnits = prev.units.filter((u) => u.id !== unitId);
      const updatedProps = prev.properties.map((p) => {
        if (p.id === target.propertyId) {
          const propUnits = updatedUnits.filter((u) => u.propertyId === p.id);
          const occupied = propUnits.filter((u) => u.status === 'occupied').length;
          return { ...p, unitCount: propUnits.length, occupied };
        }
        return p;
      });
      return { ...prev, properties: updatedProps, units: updatedUnits };
    });
  };

  // Helper to sanitize agreement payload before Firestore setDoc, preventing 1MiB overflow
  const sanitizeAgreementForFirestore = async (
    agr: Partial<MobileAgreement>,
    agId: string
  ): Promise<Partial<MobileAgreement>> => {
    const payload = { ...agr };
    const fieldsToProcess: Array<keyof MobileAgreement> = [
      'signedDocumentUrl',
      'initialAgreementUrl',
      'ownerSignedDocumentUrl',
      'documentUrl',
      'tenantUploadedIdUrl',
    ];

    for (const field of fieldsToProcess) {
      const val = payload[field];
      if (typeof val === 'string' && val.startsWith('data:')) {
        try {
          const cloudUrl = await uploadOrCompressDocument(
            val,
            `agreements/${agId}/${String(field)}_${Date.now()}`
          );
          (payload as any)[field] = cloudUrl;
        } catch (e) {
          console.warn(`Failed to auto-upload ${field}:`, e);
        }
      }
    }

    const totalBytes = getObjectByteSize(payload);
    if (totalBytes > 950000) {
      console.warn(
        `[Firestore Guard] Agreement payload size (${totalBytes} bytes) exceeds safe limit of 950KB for ${agId}. Trimming oversized data URLs.`
      );
      for (const field of fieldsToProcess) {
        const val = payload[field];
        if (typeof val === 'string' && val.startsWith('data:')) {
          (payload as any)[field] = undefined;
        }
      }
    }

    return payload;
  };

  const saveAgreement = (agr: MobileAgreement) => {
    const ownerIdToSet = agr.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const agrToSave: MobileAgreement = { ...agr, ownerId: ownerIdToSet };

    if (isFirebaseConfigured) {
      sanitizeAgreementForFirestore(agrToSave, agrToSave.id)
        .then((sanitized) => {
          setDoc(doc(db, 'agreements', agrToSave.id), sanitized, { merge: true }).catch(console.warn);
        })
        .catch(console.warn);
    }
    setState((prev) => {
      const exists = prev.agreements.some((a) => a.id === agrToSave.id);
      const updatedAgreements = exists
        ? prev.agreements.map((a) => (a.id === agrToSave.id ? agrToSave : a))
        : [agrToSave, ...prev.agreements];

      let updatedUnits = prev.units;
      if (agrToSave.status === 'active' && !agrToSave.isDraft) {
        updatedUnits = prev.units.map((u) => {
          if (u.propertyId === agrToSave.propertyId && u.unitNumber === agrToSave.unit) {
            return {
              ...u,
              status: 'occupied',
              tenant: agrToSave.tenant,
              currentTenantId: agrToSave.tenantId,
              rent: agrToSave.rent,
              deposit: agrToSave.deposit,
            };
          }
          return u;
        });
      }

      return {
        ...prev,
        agreements: updatedAgreements,
        units: updatedUnits,
      };
    });
  };

  const saveAgreementTemplate = async (template: MobileAgreementTemplate) => {
    const ownerIdToSet = template.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const tmplToSave: MobileAgreementTemplate = { ...template, ownerId: ownerIdToSet };

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'agreementTemplates', tmplToSave.id), tmplToSave, { merge: true }).catch(console.warn);
    }
    setState((prev) => {
      const exists = prev.agreementTemplates.some((t) => t.id === tmplToSave.id);
      return {
        ...prev,
        agreementTemplates: exists
          ? prev.agreementTemplates.map((t) => (t.id === tmplToSave.id ? tmplToSave : t))
          : [tmplToSave, ...prev.agreementTemplates],
      };
    });
  };

  const deleteAgreementTemplate = async (templateId: string) => {
    if (isFirebaseConfigured) {
      deleteDoc(doc(db, 'agreementTemplates', templateId)).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      agreementTemplates: prev.agreementTemplates.filter((t) => t.id !== templateId),
    }));
  };

  const deleteAgreement = async (agreementId: string) => {
    if (isFirebaseConfigured) {
      deleteDoc(doc(db, 'agreements', agreementId)).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      agreements: prev.agreements.filter((a) => a.id !== agreementId),
    }));
  };

  const deleteTenancyRequest = async (requestId: string) => {
    if (isFirebaseConfigured) {
      deleteDoc(doc(db, 'tenancyRequests', requestId)).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      tenancyRequests: (prev.tenancyRequests || []).filter((r) => r.id !== requestId),
    }));
  };

  const saveInvoice = (invoice: MobileInvoice) => {
    const invType = invoice.type || invoice.invoiceType || 'rent';
    const ownerIdToSet = invoice.ownerId || (user?.role === 'owner' ? user.id : '') || '';
    const invoiceToSave: MobileInvoice = {
      ...invoice,
      ownerId: ownerIdToSet,
      type: invType as any,
      invoiceType: invType as any,
    };

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'invoices', invoiceToSave.id), invoiceToSave, { merge: true }).catch(console.warn);
    }
    setState((prev) => {
      const exists = prev.invoices.some((i) => i.id === invoiceToSave.id);
      const updated = exists
        ? prev.invoices.map((i) => (i.id === invoiceToSave.id ? invoiceToSave : i))
        : [invoiceToSave, ...prev.invoices];

      const newNotif: MobileInAppNotification = {
        id: `notif-inv-${Date.now()}`,
        title: `Invoice Generated: ${invoiceToSave.id}`,
        body: `Total: ${formatCurrencyAmount(invoiceToSave.total, invoiceToSave.currency)} due on ${invoiceToSave.due}`,
        category: 'bills',
        isRead: false,
        createdAt: new Date().toISOString(),
        relatedEntityId: invoiceToSave.id,
        recipientId: invoiceToSave.tenantId || user?.id,
        ownerId: ownerIdToSet,
      };

      return {
        ...prev,
        invoices: updated,
        notifications: [newNotif, ...prev.notifications],
      };
    });
  };

  const markInvoicePaid = (
    invoiceId: string,
    paymentMethod: string,
    receiptNumber?: string,
    additionalMetadata?: {
      lateFeeApplied?: number;
      lateFeeCalculation?: string;
      finalTotal?: number;
      transactionId?: string;
    },
    transactionId?: string
  ) => {
    const invTarget = rawState.invoices.find((i) => i.id === invoiceId) || state.invoices.find((i) => i.id === invoiceId);
    const assignedReceipt = receiptNumber || `RCP-${Date.now().toString().slice(-6)}`;
    const now = new Date().toISOString();
    const isDepositInvoice =
      (invTarget as any)?.type === 'deposit' ||
      invTarget?.invoiceType === 'deposit' ||
      invoiceId.startsWith('INV-DEP');

    const effectiveLateFee = additionalMetadata?.lateFeeApplied ?? (invTarget?.lateFeeApplied || 0);
    const effectiveLateFeeCalc = additionalMetadata?.lateFeeCalculation ?? invTarget?.lateFeeCalculation;
    const computedBaseTotal = invTarget
      ? (typeof invTarget.amount === 'number' && invTarget.amount > 0
          ? invTarget.amount + (invTarget.tax || 0) + effectiveLateFee
          : (invTarget.total || 0) + (additionalMetadata?.lateFeeApplied && !invTarget.lateFeeApplied ? effectiveLateFee : 0))
      : 0;
    const effectiveTotal = additionalMetadata?.finalTotal ?? computedBaseTotal;

    const targetUnitNum = invTarget?.unit || '';
    const targetTenantId = invTarget?.tenantId || user?.id || '';
    const targetPropId = invTarget?.propertyId || '';
    const explicitTxnId = transactionId || additionalMetadata?.transactionId;

    const existingTxn = rawState.payments.find(
      (p) =>
        p.invoiceId === invoiceId ||
        (explicitTxnId && p.id === explicitTxnId) ||
        (receiptNumber && p.id === receiptNumber)
    );
    const resolvedTxnId =
      explicitTxnId ||
      existingTxn?.id ||
      (receiptNumber?.startsWith('TXN-') ? receiptNumber : `TXN-${Date.now().toString().slice(-6)}`);

    const updatedTxn: MobilePaymentTransaction = {
      ...(existingTxn || {}),
      id: resolvedTxnId,
      invoiceId: invTarget?.id || invoiceId,
      ownerId: invTarget?.ownerId || existingTxn?.ownerId || '',
      tenant: invTarget?.tenant || existingTxn?.tenant || 'Resident',
      tenantId: targetTenantId || existingTxn?.tenantId,
      unit: targetUnitNum || existingTxn?.unit || 'Unit',
      propertyName: invTarget?.propertyName || existingTxn?.propertyName,
      propertyId: targetPropId || existingTxn?.propertyId,
      amount: effectiveTotal,
      currency: invTarget?.currency || existingTxn?.currency || DEFAULT_CURRENCY_SYMBOL,
      date: now.split('T')[0],
      dueDate: invTarget?.due || existingTxn?.dueDate || '',
      status: 'paid',
      method: paymentMethod as any,
      type: isDepositInvoice ? 'deposit' : 'rent',
      referenceNo: existingTxn?.referenceNo || `REF/${Date.now().toString().slice(-8)}`,
      notes: isDepositInvoice
        ? `Security deposit paid via ${paymentMethod}`
        : effectiveLateFee > 0
        ? `Paid via ${paymentMethod} (Includes late fee penalty of ${effectiveLateFee})`
        : `Paid via ${paymentMethod}`,
    };

    const invoiceUpdatePayload = cleanFirestoreObject({
      status: 'paid' as const,
      paidAt: now,
      paymentMethodUsed: paymentMethod,
      receiptNumber: assignedReceipt,
      total: effectiveTotal,
      amount: invTarget?.amount || effectiveTotal,
      invoiceType: isDepositInvoice ? 'deposit' : 'rent',
      type: isDepositInvoice ? 'deposit' : 'rent',
      unit: targetUnitNum,
      propertyId: targetPropId,
      tenantId: targetTenantId,
      leaseAgreementId: invTarget?.leaseAgreementId,
      lateFeeApplied: effectiveLateFee,
      ...(effectiveLateFeeCalc ? { lateFeeCalculation: effectiveLateFeeCalc } : {}),
    });

    // Side effects computed outside setState updater
    let activatedAg: MobileAgreement | undefined;
    const updatedAgreementIds = new Set<string>();
    let targetUnitToPersist: MobileUnit | undefined;
    let propertyOccUpdate: { id: string; occupied: number } | undefined;
    let m1RentInvoice: MobileInvoice | undefined;
    const newNotifs: MobileInAppNotification[] = [];

    if (isDepositInvoice) {
      const matchedAgs = rawState.agreements.filter((a) => {
        const aUnit = (a.unit || '').toLowerCase().trim();
        const invTargetUnit = (invTarget?.unit || '').toLowerCase().trim();
        const matchDep =
          a.depositInvoiceId === invoiceId ||
          (invTarget?.leaseAgreementId && a.id === invTarget.leaseAgreementId) ||
          (invTarget &&
            aUnit &&
            invTargetUnit &&
            aUnit === invTargetUnit &&
            (!invTarget.propertyId || !a.propertyId || a.propertyId === invTarget.propertyId));
        return Boolean(matchDep && a.status !== 'terminated' && a.status !== 'cancelled');
      });

      matchedAgs.forEach((a) => {
        updatedAgreementIds.add(a.id);
        if (!activatedAg) {
          activatedAg = { ...a, depositStatus: 'paid', status: 'active' };
        }
      });

      const uNum = activatedAg?.unit || targetUnitNum;
      const cleanUNum = (uNum || '').toLowerCase().trim();
      const propId = activatedAg?.propertyId || targetPropId;

      const matchedUnit = rawState.units.find((u) => {
        const uNumClean = (u.unitNumber || '').toLowerCase().trim();
        const uIdClean = (u.id || '').toLowerCase().trim();
        return (
          cleanUNum &&
          (uNumClean === cleanUNum || uIdClean === cleanUNum) &&
          (!propId || !u.propertyId || u.propertyId === propId)
        );
      });

      if (matchedUnit) {
        targetUnitToPersist = {
          ...matchedUnit,
          status: 'occupied',
          tenant: activatedAg?.tenant || invTarget?.tenant || matchedUnit.tenant,
          currentTenantId: activatedAg?.tenantId || invTarget?.tenantId || matchedUnit.currentTenantId,
        };
      }

      if (propId) {
        const occCount = rawState.units.filter((u) => {
          if (u.propertyId !== propId) return false;
          if (targetUnitToPersist && u.id === targetUnitToPersist.id) return true;
          return u.status === 'occupied';
        }).length;
        propertyOccUpdate = { id: propId, occupied: occCount };
      }

      const cleanAgId = (activatedAg?.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const canonicalRentId = `INV-RENT-${cleanAgId}-M1`;
      const hasRentInv = rawState.invoices.some(
        (inv) => inv.id === canonicalRentId || (activatedAg?.id && inv.leaseAgreementId === activatedAg.id && inv.type === 'rent')
      );

      if (!hasRentInv && activatedAg && activatedAg.rent > 0) {
        const nextMonthDate = new Date();
        nextMonthDate.setDate(1);
        nextMonthDate.setMonth(nextMonthDate.getMonth() + 1);
        const rentDueDate = nextMonthDate.toISOString().split('T')[0];

        m1RentInvoice = {
          id: canonicalRentId,
          ownerId: activatedAg.ownerId,
          propertyId: activatedAg.propertyId,
          tenant: activatedAg.tenant,
          tenantId: activatedAg.tenantId,
          unit: activatedAg.unit,
          propertyName: activatedAg.propertyName,
          amount: activatedAg.rent,
          tax: 0,
          total: activatedAg.rent,
          due: rentDueDate,
          status: 'sent',
          currency: activatedAg.currency || DEFAULT_CURRENCY_SYMBOL,
          type: 'rent',
          invoiceType: 'rent',
          leaseAgreementId: activatedAg.id,
          items: [{ description: `Monthly Rent - Unit ${activatedAg.unit}`, amount: activatedAg.rent }],
          createdAt: now,
        };
      }

      const ownerRecipient = activatedAg?.ownerId || invTarget?.ownerId || '';
      newNotifs.push({
        id: `notif-dep-act-${Date.now()}`,
        userId: ownerRecipient || undefined,
        ownerId: ownerRecipient || undefined,
        title: 'Deposit Paid — Lease Active! 🏡',
        body: `Security deposit of ${formatCurrencyAmount(effectiveTotal, invTarget?.currency)} settled for Unit ${uNum}. Lease is now fully active!`,
        category: 'leases',
        isRead: false,
        createdAt: now,
      });
    } else if (invTarget?.ownerId) {
      newNotifs.push({
        id: `notif-pay-${Date.now()}`,
        userId: invTarget.ownerId,
        ownerId: invTarget.ownerId,
        title: 'Payment Received ✓',
        body: `Payment of ${formatCurrencyAmount(effectiveTotal, invTarget.currency)} received for Unit ${targetUnitNum || 'Unit'} via ${paymentMethod}.`,
        category: 'bills',
        isRead: false,
        createdAt: now,
        relatedEntityId: invoiceId,
      });
    }

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'invoices', invoiceId), invoiceUpdatePayload, { merge: true }).catch(console.warn);
      setDoc(doc(db, 'payments', updatedTxn.id), cleanFirestoreObject(updatedTxn), { merge: true }).catch(console.warn);
      updatedAgreementIds.forEach((agId) => {
        setDoc(doc(db, 'agreements', agId), { status: 'active', depositStatus: 'paid' }, { merge: true }).catch(console.warn);
      });
      if (targetUnitToPersist) {
        setDoc(doc(db, 'units', targetUnitToPersist.id), cleanFirestoreObject({
          status: 'occupied',
          tenant: targetUnitToPersist.tenant,
          currentTenantId: targetUnitToPersist.currentTenantId,
        }), { merge: true }).catch(console.warn);
      }
      if (propertyOccUpdate) {
        setDoc(doc(db, 'properties', propertyOccUpdate.id), { occupied: propertyOccUpdate.occupied }, { merge: true }).catch(console.warn);
      }
      if (m1RentInvoice) {
        setDoc(doc(db, 'invoices', m1RentInvoice.id), cleanFirestoreObject(m1RentInvoice), { merge: true }).catch(console.warn);
      }
      newNotifs.forEach((n) => {
        setDoc(doc(db, 'notifications', n.id), cleanFirestoreObject(n), { merge: true }).catch(console.warn);
      });
    }

    setState((prev) => {
      let updatedInvoices = prev.invoices.map((inv) => {
        if (inv.id === invoiceId) {
          return {
            ...inv,
            status: 'paid' as const,
            paidAt: now,
            paymentMethodUsed: paymentMethod,
            receiptNumber: assignedReceipt,
            total: effectiveTotal,
            invoiceType: (isDepositInvoice ? 'deposit' : 'rent') as any,
            type: (isDepositInvoice ? 'deposit' : 'rent') as any,
            lateFeeApplied: effectiveLateFee,
            ...(effectiveLateFeeCalc ? { lateFeeCalculation: effectiveLateFeeCalc } : {}),
          };
        }
        return inv;
      });
      if (m1RentInvoice) {
        updatedInvoices = [m1RentInvoice, ...updatedInvoices.filter((i) => i.id !== m1RentInvoice!.id)];
      }

      const updatedAgreements =
        updatedAgreementIds.size > 0
          ? prev.agreements.map((a) =>
              updatedAgreementIds.has(a.id)
                ? { ...a, depositStatus: 'paid' as const, status: 'active' as const }
                : a
            )
          : prev.agreements;

      const updatedUnits = targetUnitToPersist
        ? prev.units.map((u) => (u.id === targetUnitToPersist!.id ? targetUnitToPersist! : u))
        : prev.units;

      const updatedProperties = propertyOccUpdate
        ? prev.properties.map((p) =>
            p.id === propertyOccUpdate!.id ? { ...p, occupied: propertyOccUpdate!.occupied } : p
          )
        : prev.properties;

      return {
        ...prev,
        invoices: updatedInvoices,
        agreements: updatedAgreements,
        units: updatedUnits,
        properties: updatedProperties,
        payments: [updatedTxn, ...prev.payments.filter((p) => p.id !== updatedTxn.id)],
        notifications: [...newNotifs, ...prev.notifications],
      };
    });
  };

  const waiveInvoiceLateFee = async (invoiceId: string, reason = 'Waived by Property Landlord') => {
    const inv = state.invoices.find((i) => i.id === invoiceId);
    if (!inv) return;

    const baseAmount = inv.amount || 0;
    const tax = inv.tax || 0;
    const restoredTotal = baseAmount + tax;

    const updatedInvoice: MobileInvoice = {
      ...inv,
      lateFeeWaived: true,
      lateFeeWaivedReason: reason,
      lateFeeApplied: 0,
      lateFeeCalculation: 'Late fee waived by landlord',
      total: restoredTotal,
    };

    saveInvoice(updatedInvoice);

    if (inv.tenantId) {
      const notif: MobileInAppNotification = {
        id: `notif-wf-${Date.now()}`,
        userId: inv.tenantId,
        title: 'Late Fee Penalty Waived',
        body: `Your landlord has waived the late fee penalty for invoice #${inv.id}. Adjusted balance: ${formatCurrencyAmount(restoredTotal, inv.currency)}.`,
        category: 'bills',
        isRead: false,
        createdAt: new Date().toISOString(),
      };
      if (isFirebaseConfigured) {
        setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
      }
      setState((prev) => ({
        ...prev,
        notifications: [notif, ...(prev.notifications || [])],
      }));
    }
  };

  const updateLateFeeSettings = async (settings: Partial<MobileLateFeeSettings>, ownerId?: string) => {
    if (ownerId) {
      const currentOwnerSettings: MobileOwnerSettings = state.ownerSettings[ownerId] || {
        ownerId,
        planId: 'growth',
        planName: 'Growth',
        planStatus: 'active',
        trialEndsAt: null,
        subscriptionEndsAt: null,
      };
      const updatedOwnerSettings: MobileOwnerSettings = {
        ...currentOwnerSettings,
        lateFeeConfig: {
          ...(currentOwnerSettings.lateFeeConfig || state.lateFeeSettings),
          ...settings,
        },
      };
      setState((prev) => ({
        ...prev,
        ownerSettings: {
          ...prev.ownerSettings,
          [ownerId]: updatedOwnerSettings,
        },
      }));
      if (isFirebaseConfigured) {
        setDoc(doc(db, 'owners', ownerId), updatedOwnerSettings, { merge: true }).catch(console.warn);
      }
    } else {
      setState((prev) => ({
        ...prev,
        lateFeeSettings: {
          ...prev.lateFeeSettings,
          ...settings,
        },
      }));
    }
  };

  const savePayment = (payment: MobilePaymentTransaction) => {
    const ownerIdToSet = payment.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const paymentToSave: MobilePaymentTransaction = { ...payment, ownerId: ownerIdToSet };
    if (isFirebaseConfigured) {
      setDoc(doc(db, 'payments', paymentToSave.id), paymentToSave, { merge: true }).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      payments: [paymentToSave, ...prev.payments],
    }));
  };

  const saveTicket = (ticket: MobileTicket) => {
    const ownerIdToSet = ticket.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const ticketToSave: MobileTicket = { ...ticket, ownerId: ownerIdToSet };
    const notif: MobileInAppNotification = {
      id: `notif-tck-${Date.now()}`,
      userId: ownerIdToSet || undefined,
      title: `Repair Request: ${ticketToSave.category}`,
      body: `${ticketToSave.unit} reported: ${ticketToSave.issue}`,
      category: 'repairs',
      isRead: false,
      createdAt: new Date().toISOString(),
      relatedEntityId: ticketToSave.id,
      recipientId: ownerIdToSet,
      ownerId: ownerIdToSet,
    };
    if (isFirebaseConfigured) {
      setDoc(doc(db, 'tickets', ticketToSave.id), cleanFirestoreObject(ticketToSave), { merge: true }).catch(console.warn);
      setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
    }
    setState((prev) => {
      const exists = prev.tickets.some((t) => t.id === ticketToSave.id);
      const updated = exists
        ? prev.tickets.map((t) => (t.id === ticketToSave.id ? ticketToSave : t))
        : [ticketToSave, ...prev.tickets];

      return {
        ...prev,
        tickets: updated,
        notifications: [notif, ...prev.notifications],
      };
    });
  };

  const updateTicket = (ticketId: string, updates: Partial<MobileTicket>) => {
    if (isFirebaseConfigured) {
      setDoc(doc(db, 'tickets', ticketId), updates, { merge: true }).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      tickets: prev.tickets.map((t) => (t.id === ticketId ? { ...t, ...updates } : t)),
    }));
  };

  const sendStaffPaymentReminder = (ticketId: string) => {
    const target = state.tickets.find((t) => t.id === ticketId);
    if (!target) return;
    const notif: MobileInAppNotification = {
      id: `notif-rem-${Date.now()}`,
      title: 'Payment Reminder Sent',
      body: `Payment reminder for Ticket #${target.id} sent to ${target.payment?.payer || 'payer'}.`,
      category: 'repairs',
      isRead: false,
      createdAt: new Date().toISOString(),
      relatedEntityId: ticketId,
      recipientId: target.assignedStaffId || user?.id,
      ownerId: target.ownerId,
    };
    setState((prev) => ({
      ...prev,
      notifications: [notif, ...prev.notifications],
    }));
  };

  const saveMoveOut = (moveout: MobileMoveOut) => {
    const ownerIdToSet = moveout.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const moveoutToSave: MobileMoveOut = { ...moveout, ownerId: ownerIdToSet };
    if (isFirebaseConfigured) {
      setDoc(doc(db, 'moveouts', moveoutToSave.id), moveoutToSave, { merge: true }).catch(console.warn);
    }
    setState((prev) => {
      const exists = prev.moveOuts.some((m) => m.id === moveoutToSave.id);
      return {
        ...prev,
        moveOuts: exists
          ? prev.moveOuts.map((m) => (m.id === moveoutToSave.id ? moveoutToSave : m))
          : [moveoutToSave, ...prev.moveOuts],
      };
    });
  };

  const applyMoveOutSettlementState = (
    prev: MobileAppState,
    targetMoveOut: MobileMoveOut | undefined,
    settlementData?: Partial<MobileMoveOut>
  ) => {
    if (!targetMoveOut && !settlementData) {
      return {
        units: prev.units,
        agreements: prev.agreements,
        tenants: prev.tenants,
        properties: prev.properties,
      };
    }
    const unitNum = settlementData?.unit || targetMoveOut?.unit;
    const propId = settlementData?.propertyId || targetMoveOut?.propertyId;
    const tenantId = settlementData?.tenantId || targetMoveOut?.tenantId;
    const tenantName = settlementData?.tenantName || targetMoveOut?.tenantName;

    const cleanUnitStr = (s?: string) => (s || '').toLowerCase().replace(/unit\s*|-/g, '').trim();

    // Check if the unit is currently re-rented to another tenant
    const hasOtherActiveTenancy = prev.agreements.some((a) => {
      const isTargetUnit = cleanUnitStr(a.unit) === cleanUnitStr(unitNum) || a.unit === unitNum;
      const isNonTerminated = a.status === 'active';
      const isDifferentTenant = tenantId ? a.tenantId !== tenantId : a.id !== targetMoveOut?.agreementId;
      return isTargetUnit && isNonTerminated && isDifferentTenant;
    });

    const hasNewPendingRequest = (prev.tenancyRequests || []).some((r) => {
      const isTargetUnit = cleanUnitStr(r.unitNumber) === cleanUnitStr(unitNum) || r.unitNumber === unitNum || r.unitId === unitNum;
      const isDifferentTenant = tenantId ? r.tenantId !== tenantId : true;
      return isTargetUnit && (r.status === 'pending' || r.status === 'accepted') && isDifferentTenant;
    });

    const shouldFreeUnit = !hasOtherActiveTenancy && !hasNewPendingRequest;

    // 1. Free unit back to vacant ONLY IF no other active tenancy exists for this unit
    const updatedUnits = prev.units.map((u) => {
      if (shouldFreeUnit && (cleanUnitStr(u.unitNumber) === cleanUnitStr(unitNum) || u.unitNumber === unitNum || u.id === unitNum) && (!propId || u.propertyId === propId)) {
        const vacatedUnit: MobileUnit = {
          ...u,
          status: 'vacant' as const,
          tenant: null,
          currentTenantId: null,
        };
        return vacatedUnit;
      }
      return u;
    });

    // 2. Terminate all agreements for this specific vacated unit
    const updatedAgreements = prev.agreements.map((a) => {
      const isExplicitTarget = Boolean(targetMoveOut?.agreementId && (a.id === targetMoveOut.agreementId || (a as any).leaseAgreementId === targetMoveOut.agreementId));
      const cleanAgUnit = cleanUnitStr(a.unit);
      const cleanTargetUnit = cleanUnitStr(unitNum);
      const isUnitMatch = (cleanAgUnit && cleanTargetUnit && cleanAgUnit === cleanTargetUnit) || a.unit === unitNum;
      const isPropMatch = !propId || !a.propertyId || a.propertyId === propId;
      const isTenantMatch = !tenantId || a.tenantId === tenantId || (tenantName && a.tenant?.toLowerCase() === tenantName.toLowerCase()) || !a.tenantId;

      if (isExplicitTarget || (isUnitMatch && isPropMatch && isTenantMatch)) {
        const termAg: MobileAgreement = { ...a, status: 'terminated' as const, depositStatus: 'refunded' as const };
        return termAg;
      }
      return a;
    });

    // 3. Update tenant's unitsRented, unit, rent, deposit
    const updatedTenants = prev.tenants.map((t) => {
      if (t.id === tenantId || (tenantName && t.name?.toLowerCase() === tenantName.toLowerCase())) {
        const nextUnits = (t.unitsRented || []).filter((u) => cleanUnitStr(u) !== cleanUnitStr(unitNum) && u !== unitNum);

        // Find remaining active agreement for this tenant
        const remainingAg = updatedAgreements.find(
          (a) =>
            a.status === 'active' &&
            (a.tenantId === t.id || (t.email && a.tenantEmail?.toLowerCase() === t.email.toLowerCase()))
        );

        const nextUnit = remainingAg?.unit || nextUnits[0] || 'Unassigned';
        const remainingProp = remainingAg ? prev.properties.find((p) => p.id === remainingAg.propertyId) : null;

        const upTenant: MobileTenantRecord = {
          ...t,
          unit: nextUnit,
          unitsRented: remainingAg ? (nextUnits.length > 0 ? nextUnits : [remainingAg.unit]) : nextUnits,
          propertyName: remainingAg ? (remainingAg.propertyName || remainingProp?.name || t.propertyName) : (nextUnit === 'Unassigned' ? 'Unassigned' : t.propertyName),
          propertyId: remainingAg ? remainingAg.propertyId : (nextUnit === 'Unassigned' ? '' : t.propertyId),
          ownerId: remainingAg ? remainingAg.ownerId : (nextUnit === 'Unassigned' ? '' : t.ownerId),
          rent: remainingAg ? remainingAg.rent : (nextUnit === 'Unassigned' ? 0 : t.rent),
          deposit: remainingAg ? remainingAg.deposit : (nextUnit === 'Unassigned' ? 0 : t.deposit),
          leaseStart: remainingAg ? remainingAg.start : (nextUnit === 'Unassigned' ? '' : t.leaseStart),
          leaseEnd: remainingAg ? remainingAg.end : (nextUnit === 'Unassigned' ? '' : t.leaseEnd),
          currency: remainingAg ? remainingAg.currency : t.currency,
        };
        return upTenant;
      }
      return t;
    });

    // 4. Update property occupancy counts
    const updatedProperties = prev.properties.map((p) => {
      if (!propId || p.id === propId) {
        const occ = updatedUnits.filter((u) => u.propertyId === p.id && u.status === 'occupied').length;
        const upProp: MobileProperty = { ...p, occupied: occ };
        return upProp;
      }
      return p;
    });

    // 5. Void any pending/overdue rent/deposit invoices for this vacated tenancy
    const updatedInvoices = prev.invoices.map((inv) => {
      if (inv.status === 'paid' || inv.status === 'cancelled' || (inv as any).status === 'void' || (inv as any).status === 'refunded') return inv;
      const isForThisUnit =
        (cleanUnitStr(inv.unit) === cleanUnitStr(unitNum) || inv.unit === unitNum || (inv as any).unitId === unitNum) &&
        (!propId || !inv.propertyId || inv.propertyId === propId);
      const isForThisTenant =
        (!tenantId || inv.tenantId === tenantId) ||
        (tenantName && inv.tenant?.toLowerCase() === tenantName.toLowerCase());

      if (!isForThisUnit || !isForThisTenant) return inv;

      if (targetMoveOut?.agreementId && inv.leaseAgreementId && inv.leaseAgreementId !== targetMoveOut.agreementId) {
        return inv;
      }
      const moTime = new Date((targetMoveOut as any)?.createdAt || targetMoveOut?.moveOutDate || 0).getTime();
      const invTime = new Date(inv.createdAt || inv.due || 0).getTime();
      if (moTime > 0 && invTime > moTime && !inv.leaseAgreementId) {
        return inv;
      }

      const voidedInv = {
        ...inv,
        status: 'void' as any,
        notes: 'Voided automatically upon move-out conclusion and settlement.',
      };
      return voidedInv;
    });

    // 6. Archive matching tenancyRequests for this vacated unit & tenant
    const updatedTenancyRequests = (prev.tenancyRequests || []).map((r) => {
      const isTargetUnit = cleanUnitStr(r.unitNumber) === cleanUnitStr(unitNum) || r.unitNumber === unitNum || r.unitId === unitNum;
      const isTenantMatch = !tenantId || r.tenantId === tenantId || (tenantName && r.tenantName?.toLowerCase() === tenantName.toLowerCase());
      if (isTargetUnit && isTenantMatch) {
        const archivedReq: MobileTenancyRequest = { ...r, status: 'archived' as const };
        return archivedReq;
      }
      return r;
    });

    return {
      units: updatedUnits,
      agreements: updatedAgreements,
      tenants: updatedTenants,
      properties: updatedProperties,
      invoices: updatedInvoices,
      tenancyRequests: updatedTenancyRequests,
    };
  };

  const persistMoveOutSideEffects = (
    sideEffects: Partial<ReturnType<typeof applyMoveOutSettlementState>>,
    baseState: MobileAppState
  ) => {
    if (!isFirebaseConfigured || !sideEffects) return;
    sideEffects.units?.forEach((u) => {
      const prevU = baseState.units.find((ou) => ou.id === u.id);
      if (prevU && prevU.status !== u.status) {
        setDoc(doc(db, 'units', u.id), cleanFirestoreObject({
          status: u.status,
          tenant: u.tenant ?? null,
          currentTenantId: u.currentTenantId ?? null,
        }), { merge: true }).catch(console.warn);
      }
    });
    sideEffects.agreements?.forEach((a) => {
      const prevA = baseState.agreements.find((oa) => oa.id === a.id);
      if (prevA && (prevA.status !== a.status || prevA.depositStatus !== a.depositStatus)) {
        setDoc(doc(db, 'agreements', a.id), cleanFirestoreObject({
          status: a.status,
          depositStatus: a.depositStatus,
        }), { merge: true }).catch(console.warn);
      }
    });
    sideEffects.tenants?.forEach((t) => {
      const prevT = baseState.tenants.find((ot) => ot.id === t.id);
      if (prevT && (prevT.unit !== t.unit || (prevT.unitsRented?.length || 0) !== (t.unitsRented?.length || 0))) {
        setDoc(doc(db, 'tenants', t.id), cleanFirestoreObject(t), { merge: true }).catch(console.warn);
      }
    });
    sideEffects.properties?.forEach((p) => {
      const prevP = baseState.properties.find((op) => op.id === p.id);
      if (prevP && prevP.occupied !== p.occupied) {
        setDoc(doc(db, 'properties', p.id), { occupied: p.occupied }, { merge: true }).catch(console.warn);
      }
    });
    sideEffects.invoices?.forEach((inv) => {
      const prevI = baseState.invoices.find((oi) => oi.id === inv.id);
      if (prevI && prevI.status !== inv.status) {
        setDoc(doc(db, 'invoices', inv.id), cleanFirestoreObject({
          status: inv.status,
          notes: (inv as any).notes,
        }), { merge: true }).catch(console.warn);
      }
    });
    sideEffects.tenancyRequests?.forEach((r) => {
      const prevR = baseState.tenancyRequests.find((or) => or.id === r.id);
      if (prevR && prevR.status !== r.status) {
        setDoc(doc(db, 'tenancyRequests', r.id), { status: r.status }, { merge: true }).catch(console.warn);
      }
    });
  };

  const createDepositSettlement = (settlement: Partial<MobileMoveOut> & Partial<MobileDepositSettlement>) => {
    const isSettled = (settlement.status as string) === 'settled' || settlement.status === 'refund_completed' || (settlement.status as string) === 'refunded';
    const moveOutStatus = isSettled ? 'refund_completed' : 'refund_scheduled';
    const settlementStatus = isSettled ? 'refunded' : 'awaiting_tenant_approval';
    const now = new Date().toISOString();

    const matchedMo = rawState.moveOuts.find(
      (m) => m.id === settlement.id || m.id === settlement.moveOutId || (settlement.unit && m.unit === settlement.unit && (!settlement.propertyId || m.propertyId === settlement.propertyId))
    );
    const matchedAg = rawState.agreements.find(
      (a) =>
        (settlement.agreementId && a.id === settlement.agreementId) ||
        (matchedMo?.agreementId && a.id === matchedMo.agreementId) ||
        (settlement.unit && a.unit === settlement.unit && (!settlement.propertyId || !a.propertyId || a.propertyId === settlement.propertyId) && a.status !== 'terminated')
    );
    const matchedTenant = rawState.tenants.find(
      (t) =>
        t.id === (settlement.tenantId || matchedMo?.tenantId || matchedAg?.tenantId) ||
        (settlement.tenantEmail && t.email?.toLowerCase() === settlement.tenantEmail.toLowerCase())
    );

    const resolvedOwnerId =
      settlement.ownerId ||
      matchedMo?.ownerId ||
      matchedAg?.ownerId ||
      matchedTenant?.ownerId ||
      (user?.role === 'owner' ? user.id : user?.ownerId) ||
      '';
    const resolvedUnit = settlement.unit || matchedMo?.unit || matchedAg?.unit || '';
    const resolvedPropId = settlement.propertyId || matchedMo?.propertyId || matchedAg?.propertyId || '';
    const resolvedTenantId = settlement.tenantId || matchedMo?.tenantId || matchedAg?.tenantId || matchedTenant?.id || '';
    const resolvedTenantName = settlement.tenantName || matchedMo?.tenantName || matchedAg?.tenant || matchedTenant?.name || 'Resident';
    const resolvedTenantEmail = settlement.tenantEmail || (matchedMo as any)?.tenantEmail || matchedAg?.tenantEmail || matchedTenant?.email || '';
    const resolvedAgreementId = settlement.agreementId || matchedMo?.agreementId || matchedAg?.id || '';
    const resolvedCurrency = normalizeCurrencyCode(settlement.currency || matchedMo?.currency || matchedAg?.currency || 'USD');
    const resolvedGross = (settlement as any).grossDepositHeld ?? (settlement as any).depositHeld ?? (settlement as any).deposit ?? matchedMo?.depositHeld ?? matchedMo?.deposit ?? matchedAg?.deposit ?? 0;
    const resolvedTotalDeductions = settlement.totalDeductions ?? matchedMo?.totalDeductions ?? 0;
    const resolvedNetRefund = (settlement as any).netRefundableAmount ?? settlement.netRefundAmount ?? Math.max(0, resolvedGross - resolvedTotalDeductions);

    const baseId = settlement.id || matchedMo?.id || `MO-${Date.now()}`;
    const settleDocId = baseId.startsWith('DEP-SETTLE-') ? baseId : `DEP-SETTLE-${baseId}`;
    const resolvedMoveOutId = settlement.moveOutId || matchedMo?.id || (baseId.startsWith('DEP-SETTLE-') ? baseId.replace(/^DEP-SETTLE-/, '') : baseId);

    const settlePayload: MobileDepositSettlement = {
      id: settleDocId,
      moveOutId: resolvedMoveOutId,
      agreementId: resolvedAgreementId,
      ownerId: resolvedOwnerId,
      unit: resolvedUnit,
      propertyId: resolvedPropId,
      propertyName: settlement.propertyName || matchedMo?.propertyName || matchedAg?.propertyName,
      tenantId: resolvedTenantId,
      tenantName: resolvedTenantName,
      tenantEmail: resolvedTenantEmail || undefined,
      currency: resolvedCurrency,
      grossDepositHeld: resolvedGross,
      totalDeductions: resolvedTotalDeductions,
      netRefundableAmount: resolvedNetRefund,
      status: settlementStatus as any,
      deductions:
        settlement.deductions && settlement.deductions.length > 0
          ? settlement.deductions
          : (settlement.inspectionChecklist || matchedMo?.inspectionChecklist || [])
              .filter((c) => c.deduction > 0)
              .map((c, i) => ({
                id: `ded-${i}`,
                title: `${c.room} - ${c.item}`,
                amount: c.deduction,
                category: 'repair_damage',
              })),
      createdAt: settlement.createdAt || now,
      ...({ updatedAt: now } as any),
      ...(isSettled ? { disbursedAt: now } : {}),
    };

    const nextDepStatus = isSettled ? 'refunded' : 'settlement_pending';
    const sideEffects: Partial<ReturnType<typeof applyMoveOutSettlementState>> = isSettled
      ? applyMoveOutSettlementState(rawState, matchedMo || ({ ...settlement, unit: resolvedUnit, propertyId: resolvedPropId, tenantId: resolvedTenantId, tenantName: resolvedTenantName, agreementId: resolvedAgreementId } as any), settlement)
      : {};

    const notif: MobileInAppNotification = {
      id: `notif-settle-${Date.now()}`,
      userId: resolvedTenantId || undefined,
      ownerId: resolvedOwnerId || undefined,
      title: isSettled ? 'Deposit Settlement Finalized ✓' : 'Deposit Settlement Statement Ready',
      body: isSettled
        ? `Move-out settlement for Unit ${resolvedUnit} completed (${formatCurrencyAmount(resolvedNetRefund, resolvedCurrency)}). Unit is now vacant and ready for leasing.`
        : `Inspection completed for Unit ${resolvedUnit}. Net refundable deposit: ${formatCurrencyAmount(resolvedNetRefund, resolvedCurrency)}. Please review and claim.`,
      category: 'leases',
      isRead: false,
      createdAt: now,
      relatedEntityId: settleDocId,
    };

    if (isFirebaseConfigured) {
      setDoc(
        doc(db, 'moveouts', resolvedMoveOutId),
        cleanFirestoreObject({
          ...settlement,
          id: resolvedMoveOutId,
          ownerId: resolvedOwnerId,
          agreementId: resolvedAgreementId,
          unit: resolvedUnit,
          propertyId: resolvedPropId,
          tenantId: resolvedTenantId,
          tenantName: resolvedTenantName,
          currency: resolvedCurrency,
          depositHeld: resolvedGross,
          totalDeductions: resolvedTotalDeductions,
          netRefundAmount: resolvedNetRefund,
          status: moveOutStatus,
          settlementStatus,
          ...(isSettled ? { settledAt: now } : {}),
        }),
        { merge: true }
      ).catch(console.warn);

      setDoc(doc(db, 'depositSettlements', settleDocId), cleanFirestoreObject(settlePayload), { merge: true }).catch(console.warn);
      if (settlement.id && settlement.id !== settleDocId && settlement.id.startsWith('DEP-SETTLE-')) {
        deleteDoc(doc(db, 'depositSettlements', settlement.id)).catch(() => {});
      }
      if (!isSettled && resolvedAgreementId) {
        setDoc(doc(db, 'agreements', resolvedAgreementId), { depositStatus: nextDepStatus }, { merge: true }).catch(console.warn);
      }
      setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
      if (isSettled) {
        persistMoveOutSideEffects(sideEffects, rawState);
      }
    }

    if (resolvedTenantId) {
      logCommunication({
        type: isSettled ? 'deposit_settlement_completed' : 'deposit_settlement_created',
        category: 'deposit',
        title: notif.title,
        body: notif.body,
        channels: ['in_app', 'email'],
        recipientId: resolvedTenantId,
        recipientName: resolvedTenantName,
        recipientRole: 'tenant',
        recipientContact: { email: resolvedTenantEmail || undefined },
        senderId: resolvedOwnerId || 'system',
        senderName: 'Property Owner',
        senderRole: 'owner',
        ownerId: resolvedOwnerId,
        unitNumber: resolvedUnit,
        relatedEntityId: settleDocId,
        deliveryStatus: { inApp: 'delivered' },
      }).catch(console.warn);
    }

    setState((prev) => {
      const updatedMoveOuts = prev.moveOuts.map((m) =>
        m.id === resolvedMoveOutId || m.id === settlement.id
          ? { ...m, ...(settlement as any), ownerId: resolvedOwnerId, agreementId: resolvedAgreementId, status: moveOutStatus as any, settlementStatus: settlementStatus as any }
          : m
      );
      const updatedAgreements =
        !isSettled && resolvedAgreementId
          ? prev.agreements.map((a) => (a.id === resolvedAgreementId ? { ...a, depositStatus: nextDepStatus as any } : a))
          : (sideEffects.agreements || prev.agreements);
      const updatedSettlements = [
        settlePayload,
        ...prev.depositSettlements.filter((s) => s.id !== settleDocId && s.id !== settlement.id),
      ];

      return {
        ...prev,
        moveOuts: updatedMoveOuts,
        depositSettlements: updatedSettlements,
        ...sideEffects,
        agreements: updatedAgreements,
        notifications: [notif, ...prev.notifications],
      };
    });
  };

  const completeDepositPayout = async (
    settlementId: string,
    payoutDetails?: { method?: string; referenceNo?: string; notes?: string }
  ): Promise<void> => {
    const strippedId = settlementId.replace(/^DEP-SETTLE-/, '');
    const now = new Date().toISOString();
    const matchedSettle = rawState.depositSettlements.find(
      (s) => s.id === settlementId || s.id === strippedId || s.id === `DEP-SETTLE-${strippedId}`
    );
    const matchedMo = rawState.moveOuts.find(
      (m) =>
        m.id === settlementId ||
        m.id === strippedId ||
        (matchedSettle && (m.id === matchedSettle.moveOutId || m.unit === matchedSettle.unit))
    );

    const targetUnit = matchedSettle?.unit || matchedMo?.unit || '';
    const targetPropId = matchedSettle?.propertyId || matchedMo?.propertyId || '';
    const targetTenantId = matchedSettle?.tenantId || matchedMo?.tenantId || '';
    const targetTenantName = matchedSettle?.tenantName || matchedMo?.tenantName || 'Resident';
    const targetOwnerId = matchedSettle?.ownerId || matchedMo?.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const targetCurrency = normalizeCurrencyCode(matchedSettle?.currency || matchedMo?.currency || 'USD');
    const refundAmount = matchedSettle?.netRefundableAmount ?? matchedMo?.netRefundAmount ?? 0;
    const payoutMethod = payoutDetails?.method || matchedSettle?.disbursementMethod || 'Bank Transfer';

    const updatedSettle: MobileDepositSettlement | undefined = matchedSettle
      ? {
          ...matchedSettle,
          status: 'refunded',
          disbursedAt: now,
          disbursementMethod: payoutMethod,
          ...({ ...(payoutDetails?.referenceNo || (matchedSettle as any).payoutRef ? { payoutRef: payoutDetails?.referenceNo || (matchedSettle as any).payoutRef } : {}), updatedAt: now } as any),
        }
      : undefined;

    const updatedMo: MobileMoveOut | undefined = matchedMo
      ? {
          ...matchedMo,
          status: 'refund_completed',
          settledAt: now,
          settlementStatus: 'refunded',
        }
      : undefined;

    const refundTxn: MobilePaymentTransaction | undefined =
      refundAmount > 0
        ? {
            id: `TXN-DEP-REF-${Date.now().toString().slice(-6)}`,
            ownerId: targetOwnerId,
            tenant: targetTenantName,
            tenantId: targetTenantId,
            unit: targetUnit,
            propertyId: targetPropId,
            propertyName: matchedSettle?.propertyName || matchedMo?.propertyName,
            amount: refundAmount,
            currency: targetCurrency,
            date: now.split('T')[0],
            status: 'paid',
            direction: 'outflow',
            method: payoutMethod as any,
            type: 'deposit_refund',
            referenceNo: payoutDetails?.referenceNo || `REF-DEP-${Date.now().toString().slice(-6)}`,
            notes: payoutDetails?.notes || `Deposit refund disbursed for Unit ${targetUnit}`,
          }
        : undefined;

    const sideEffects = applyMoveOutSettlementState(
      rawState,
      matchedMo || ({ unit: targetUnit, propertyId: targetPropId, tenantId: targetTenantId, tenantName: targetTenantName, agreementId: matchedSettle?.agreementId } as any)
    );

    const tenantNotif: MobileInAppNotification = {
      id: `notif-payout-${Date.now()}`,
      userId: targetTenantId || undefined,
      ownerId: targetOwnerId || undefined,
      title: 'Deposit Refund Disbursed ✓',
      body: `Security deposit refund of ${formatCurrencyAmount(refundAmount, targetCurrency)} for Unit ${targetUnit} has been disbursed via ${payoutMethod}.`,
      category: 'bills',
      isRead: false,
      createdAt: now,
      relatedEntityId: matchedSettle?.id || matchedMo?.id || settlementId,
    };

    if (isFirebaseConfigured) {
      if (updatedSettle) {
        await setDoc(doc(db, 'depositSettlements', updatedSettle.id), cleanFirestoreObject(updatedSettle), { merge: true }).catch(console.warn);
      }
      if (updatedMo) {
        await setDoc(doc(db, 'moveouts', updatedMo.id), cleanFirestoreObject(updatedMo), { merge: true }).catch(console.warn);
      }
      if (refundTxn) {
        await setDoc(doc(db, 'payments', refundTxn.id), cleanFirestoreObject(refundTxn), { merge: true }).catch(console.warn);
      }
      persistMoveOutSideEffects(sideEffects, rawState);
      await setDoc(doc(db, 'notifications', tenantNotif.id), cleanFirestoreObject(tenantNotif), { merge: true }).catch(console.warn);
    }

    if (targetTenantId) {
      logCommunication({
        type: 'deposit_refund_disbursed',
        category: 'deposit',
        title: tenantNotif.title,
        body: tenantNotif.body,
        channels: ['in_app', 'email', 'sms'],
        recipientId: targetTenantId,
        recipientName: targetTenantName,
        recipientRole: 'tenant',
        recipientContact: { email: matchedSettle?.tenantEmail },
        senderId: targetOwnerId || 'system',
        senderName: 'Property Owner',
        senderRole: 'owner',
        ownerId: targetOwnerId,
        unitNumber: targetUnit,
        relatedEntityId: updatedSettle?.id || updatedMo?.id,
        deliveryStatus: { inApp: 'delivered' },
      }).catch(console.warn);
    }

    setState((prev) => ({
      ...prev,
      depositSettlements: updatedSettle
        ? prev.depositSettlements.map((s) => (s.id === updatedSettle.id ? updatedSettle : s))
        : prev.depositSettlements,
      moveOuts: updatedMo
        ? prev.moveOuts.map((m) => (m.id === updatedMo.id ? updatedMo : m))
        : prev.moveOuts,
      payments: refundTxn ? [refundTxn, ...prev.payments] : prev.payments,
      ...sideEffects,
      notifications: [tenantNotif, ...prev.notifications],
    }));
  };

  const saveDepositSettlement = async (settlement: MobileDepositSettlement) => {
    if (isFirebaseConfigured) {
      await setDoc(doc(db, 'depositSettlements', settlement.id), cleanFirestoreObject(settlement), { merge: true }).catch(console.warn);
      if (settlement.id.startsWith('DEP-SETTLE-')) {
        const stripped = settlement.id.replace('DEP-SETTLE-', '');
        await setDoc(doc(db, 'depositSettlements', stripped), cleanFirestoreObject(settlement), { merge: true }).catch(console.warn);
      }
    }
    setState((prev) => {
      const exists = prev.depositSettlements.some((s) => s.id === settlement.id);
      return {
        ...prev,
        depositSettlements: exists
          ? prev.depositSettlements.map((s) => (s.id === settlement.id ? settlement : s))
          : [settlement, ...prev.depositSettlements],
      };
    });
  };

  const respondToDepositSettlement = async (
    settlementId: string,
    status: 'approved' | 'rejected' | 'contested',
    notes?: string,
    payoutDetails?: any
  ) => {
    const strippedId = settlementId.replace(/^DEP-SETTLE-/, '');
    const now = new Date().toISOString();
    const matched = rawState.depositSettlements.find((s) => s.id === settlementId || s.id === strippedId || s.id === `DEP-SETTLE-${strippedId}`);
    const matchedMo = rawState.moveOuts.find(
      (m) =>
        m.id === settlementId ||
        m.id === strippedId ||
        (matched && (m.id === matched.moveOutId || m.unit === matched.unit))
    );

    const isApproved = status === 'approved';
    const isContestedOrRejected = status === 'rejected' || status === 'contested';

    const updatedSettlement: Partial<MobileDepositSettlement> = {
      status,
      chosenPayoutDetails: payoutDetails || matched?.chosenPayoutDetails,
      rejectionReason: isContestedOrRejected ? notes : undefined,
      revisionNotes: isContestedOrRejected ? notes : undefined,
      ...({ updatedAt: now } as any),
    };

    const updatedMoveOut: Partial<MobileMoveOut> = {
      status: isApproved ? 'refund_scheduled' : 'disputed',
      settlementStatus: status,
      tenantApprovedSettlement: isApproved,
      tenantDisputeRaised: isContestedOrRejected,
      chosenPayoutDetails: payoutDetails || matchedMo?.chosenPayoutDetails,
    };

    const targetOwnerId = matched?.ownerId || matchedMo?.ownerId || '';
    const targetUnit = matched?.unit || matchedMo?.unit || '';
    const targetTenantName = matched?.tenantName || matchedMo?.tenantName || user?.displayName || 'Resident';

    const ownerNotif: MobileInAppNotification | null = targetOwnerId
      ? {
          id: `notif-settle-resp-${Date.now()}`,
          userId: targetOwnerId,
          ownerId: targetOwnerId,
          title: isApproved ? `Settlement Approved: Unit ${targetUnit}` : `Settlement ${status === 'contested' ? 'Contested' : 'Rejected'}: Unit ${targetUnit}`,
          body: isApproved
            ? `${targetTenantName} approved the deposit settlement for Unit ${targetUnit}. Ready for refund disbursement.`
            : `${targetTenantName} ${status === 'contested' ? 'contested' : 'rejected'} the deposit settlement for Unit ${targetUnit}.${notes ? ` Reason: "${notes}"` : ''}`,
          category: 'leases',
          isRead: false,
          createdAt: now,
          relatedEntityId: matched?.id || settlementId,
        }
      : null;

    if (isFirebaseConfigured) {
      try {
        const settleDocKey = matched?.id || settlementId;
        await setDoc(doc(db, 'depositSettlements', settleDocKey), cleanFirestoreObject(updatedSettlement), { merge: true });
        if (strippedId && strippedId !== settleDocKey) {
          await setDoc(doc(db, 'depositSettlements', strippedId), cleanFirestoreObject(updatedSettlement), { merge: true });
        }
        if (matchedMo) {
          await setDoc(doc(db, 'moveouts', matchedMo.id), cleanFirestoreObject(updatedMoveOut), { merge: true });
        }
        if (ownerNotif) {
          await setDoc(doc(db, 'notifications', ownerNotif.id), cleanFirestoreObject(ownerNotif), { merge: true });
        }
      } catch (err) {
        console.warn('Firestore respondToDepositSettlement error:', err);
      }
    }

    if (targetOwnerId && ownerNotif) {
      logCommunication({
        type: isApproved ? 'deposit_settlement_approved' : 'deposit_settlement_contested',
        category: 'deposit',
        title: ownerNotif.title,
        body: ownerNotif.body,
        channels: ['in_app', 'email'],
        recipientId: targetOwnerId,
        recipientName: 'Property Owner',
        recipientRole: 'owner',
        recipientContact: {},
        senderId: matched?.tenantId || matchedMo?.tenantId || user?.id || 'tenant',
        senderName: targetTenantName,
        senderRole: 'system',
        ownerId: targetOwnerId,
        unitNumber: targetUnit,
        relatedEntityId: matched?.id || settlementId,
        deliveryStatus: { inApp: 'delivered' },
      }).catch(console.warn);
    }

    setState((prev) => ({
      ...prev,
      depositSettlements: prev.depositSettlements.map((s) =>
        s.id === settlementId || s.id === strippedId || s.id === matched?.id || (matchedMo && s.unit === matchedMo.unit)
          ? { ...s, ...updatedSettlement }
          : s
      ),
      moveOuts: prev.moveOuts.map((m) =>
        m.id === matchedMo?.id || m.id === settlementId || m.id === strippedId || (matched && m.unit === matched.unit)
          ? { ...m, ...updatedMoveOut }
          : m
      ),
      notifications: ownerNotif ? [ownerNotif, ...prev.notifications] : prev.notifications,
    }));
  };

  const confirmRefundReceipt = async (claimOrMoveOutOrSettleId: string) => {
    const strippedId = claimOrMoveOutOrSettleId.replace(/^DEP-SETTLE-/, '');
    const now = new Date().toISOString();

    const matchedSettle = rawState.depositSettlements.find(
      (s) => s.id === claimOrMoveOutOrSettleId || s.id === strippedId || s.id === `DEP-SETTLE-${strippedId}`
    );
    const matchedMo = rawState.moveOuts.find(
      (m) =>
        m.id === claimOrMoveOutOrSettleId ||
        m.id === strippedId ||
        (matchedSettle && (m.unit === matchedSettle.unit || m.id === matchedSettle.moveOutId))
    );

    const targetUnit = matchedMo?.unit || matchedSettle?.unit;
    const targetPropId = matchedMo?.propertyId || matchedSettle?.propertyId;
    const targetTenantId = matchedMo?.tenantId || matchedSettle?.tenantId;
    const targetTenantName = matchedMo?.tenantName || matchedSettle?.tenantName;
    const targetOwnerId = matchedSettle?.ownerId || matchedMo?.ownerId || '';

    const settlementsToPersist: MobileDepositSettlement[] = [];
    const updatedSettlements = rawState.depositSettlements.map((s) => {
      if (
        s.id === claimOrMoveOutOrSettleId ||
        s.id === strippedId ||
        s.id === `DEP-SETTLE-${strippedId}` ||
        (targetUnit && s.unit === targetUnit)
      ) {
        const upSettle: MobileDepositSettlement = {
          ...s,
          status: 'refunded',
          tenantConfirmedReceipt: true,
          tenantConfirmedAt: now,
        };
        settlementsToPersist.push(upSettle);
        return upSettle;
      }
      return s;
    });

    const moveOutsToPersist: MobileMoveOut[] = [];
    const updatedMoveOuts = rawState.moveOuts.map((m) => {
      if (
        m.id === matchedMo?.id ||
        m.id === claimOrMoveOutOrSettleId ||
        m.id === strippedId ||
        (targetUnit && m.unit === targetUnit)
      ) {
        const upMo: MobileMoveOut = {
          ...m,
          status: 'refund_completed',
          settledAt: now,
          tenantConfirmedReceipt: true,
          tenantConfirmedAt: now,
        };
        moveOutsToPersist.push(upMo);
        return upMo;
      }
      return m;
    });

    const sideEffects = applyMoveOutSettlementState(
      rawState,
      matchedMo || ({ unit: targetUnit, propertyId: targetPropId, tenantId: targetTenantId, tenantName: targetTenantName, agreementId: matchedSettle?.agreementId } as any)
    );

    const notif: MobileInAppNotification = {
      id: `notif-ref-conf-${Date.now()}`,
      userId: targetOwnerId || targetTenantId || undefined,
      ownerId: targetOwnerId || undefined,
      title: 'Deposit Refund Confirmed ✓',
      body: `Deposit refund receipt confirmed for Unit ${targetUnit || ''}. Tenancy has concluded and obligations cleared.`,
      category: 'bills',
      isRead: false,
      createdAt: now,
      relatedEntityId: matchedSettle?.id || matchedMo?.id || claimOrMoveOutOrSettleId,
    };

    if (isFirebaseConfigured) {
      settlementsToPersist.forEach((upSettle) => {
        setDoc(doc(db, 'depositSettlements', upSettle.id), cleanFirestoreObject(upSettle), { merge: true }).catch(console.warn);
      });
      moveOutsToPersist.forEach((upMo) => {
        setDoc(doc(db, 'moveouts', upMo.id), cleanFirestoreObject(upMo), { merge: true }).catch(console.warn);
      });
      persistMoveOutSideEffects(sideEffects, rawState);
      setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
    }

    setState((prev) => ({
      ...prev,
      depositSettlements: updatedSettlements,
      moveOuts: updatedMoveOuts,
      ...sideEffects,
      notifications: [notif, ...prev.notifications],
    }));
  };

  const confirmCashClaim = (claimOrMoveOutId: string) => {
    const now = new Date().toISOString();
    const targetClaim = (rawState.cashClaims || []).find((c) => c.id === claimOrMoveOutId);

    // Dual confirmation: whoever made the claim can never approve it themselves, and a tenant can never approve a
    // payment that a tenant recorded. Owners and managers approve tenant claims; tenants confirm owner claims.
    if (targetClaim && user?.id) {
      const isClaimant =
        targetClaim.claimedBy === user.id || (targetClaim.claimedByRole === 'tenant' && targetClaim.tenantId === user.id);
      if (isClaimant || (targetClaim.claimedByRole === 'tenant' && role === 'tenant')) {
        Alert.alert('Not allowed', 'This must be approved by the other party, not by the person who recorded it.');
        return;
      }
    }
    let updatedCashClaims = rawState.cashClaims || [];
    let updatedPayments = rawState.payments;
    let updatedInvoices = rawState.invoices;
    let updatedSettlements = rawState.depositSettlements;

    let confirmedClaimToPersist: MobileCashHandoverClaim | undefined;
    let txnToPersist: MobilePaymentTransaction | undefined;
    let txnStatusUpdateId: string | undefined;
    let invPaidUpdateId: string | undefined;
    const settlementsToPersist: MobileDepositSettlement[] = [];
    const moveOutsToPersist: MobileMoveOut[] = [];

    if (targetClaim) {
      const confirmedClaim: MobileCashHandoverClaim = {
        ...targetClaim,
        status: 'confirmed',
        confirmedAt: now,
        confirmedBy: user?.id,
        confirmedByName: role === 'manager' ? 'Property Manager' : 'Property Owner',
      };
      confirmedClaimToPersist = confirmedClaim;
      updatedCashClaims = updatedCashClaims.map((c) => (c.id === claimOrMoveOutId ? confirmedClaim : c));

      // Reconcile or create payment transaction
      const existingTxn = rawState.payments.find(
        (p) =>
          p.cashClaimId === claimOrMoveOutId ||
          (p.tenantId === targetClaim.tenantId &&
            (!targetClaim.propertyId || !p.propertyId || p.propertyId === targetClaim.propertyId) &&
            p.unit === targetClaim.unit &&
            p.status === 'pending_confirmation')
      );
      if (existingTxn) {
        updatedPayments = rawState.payments.map((p) =>
          p.id === existingTxn.id ? { ...p, status: 'paid' as const, method: 'Cash Handover' } : p
        );
        txnStatusUpdateId = existingTxn.id;
      } else {
        const newTxn: MobilePaymentTransaction = {
          id: `TXN-CSH-${Date.now().toString().slice(-6)}`,
          ownerId: targetClaim.ownerId,
          tenant: targetClaim.tenantName,
          tenantId: targetClaim.tenantId,
          unit: targetClaim.unit,
          unitId: targetClaim.unit,
          propertyId: targetClaim.propertyId,
          propertyName: targetClaim.propertyName || 'Property Premises',
          amount: targetClaim.amount,
          currency: targetClaim.currency || DEFAULT_CURRENCY_SYMBOL,
          date: targetClaim.handoverDate || now.split('T')[0],
          status: 'paid',
          direction: targetClaim.direction || 'inflow',
          method: 'Cash Handover',
          type: (targetClaim.type as any) || 'rent',
          cashClaimId: targetClaim.id,
          notes: `Confirmed cash handover. Location: ${targetClaim.handoverLocation || 'On-Site'}. Ref #${targetClaim.id}`,
        };
        updatedPayments = [newTxn, ...rawState.payments];
        txnToPersist = newTxn;
      }

      // Mark any matching unpaid invoice as paid
      const matchingInv = targetClaim.invoiceId
        ? rawState.invoices.find((inv) => inv.id === targetClaim.invoiceId)
        : rawState.invoices.find(
            (inv) =>
              inv.tenantId === targetClaim.tenantId &&
              (!targetClaim.propertyId || !inv.propertyId || inv.propertyId === targetClaim.propertyId) &&
              inv.unit === targetClaim.unit &&
              inv.status !== 'paid'
          );
      if (matchingInv) {
        updatedInvoices = rawState.invoices.map((inv) =>
          inv.id === matchingInv.id
            ? {
                ...inv,
                status: 'paid' as const,
                paidAt: now,
                paymentMethodUsed: 'Cash Handover',
                receiptNumber: `RCP-CSH-${Date.now().toString().slice(-6)}`,
              }
            : inv
        );
        invPaidUpdateId = matchingInv.id;
      }
    }

    const isDepositRefund =
      targetClaim?.type === 'deposit_refund' ||
      targetClaim?.direction === 'outflow' ||
      Boolean(targetClaim?.settlementId) ||
      Boolean(targetClaim?.moveOutId);

    const targetSettle = isDepositRefund
      ? rawState.depositSettlements.find(
          (s) =>
            (targetClaim?.settlementId &&
              (s.id === targetClaim.settlementId ||
                s.id === `DEP-SETTLE-${targetClaim.settlementId}` ||
                s.id.replace(/^DEP-SETTLE-/i, '') === targetClaim.settlementId.replace(/^DEP-SETTLE-/i, ''))) ||
            (targetClaim?.moveOutId && (s.id === `DEP-SETTLE-${targetClaim.moveOutId}` || (s as any).moveOutId === targetClaim.moveOutId)) ||
            (targetClaim && s.cashClaimId === targetClaim.id) ||
            (targetClaim?.unit && s.unit === targetClaim.unit && s.status !== 'refunded')
        )
      : undefined;

    if (targetSettle) {
      updatedSettlements = rawState.depositSettlements.map((s) => {
        if (s.id === targetSettle.id) {
          const upSettle: MobileDepositSettlement = {
            ...s,
            status: 'refunded',
            tenantConfirmedReceipt: true,
            tenantConfirmedAt: now,
          };
          settlementsToPersist.push(upSettle);
          return upSettle;
        }
        return s;
      });
    }

    const targetMoveOut = rawState.moveOuts.find(
      (m) =>
        m.id === claimOrMoveOutId ||
        m.id === claimOrMoveOutId.replace(/^DEP-SETTLE-/i, '') ||
        (targetClaim?.moveOutId && (m.id === targetClaim.moveOutId || m.id === targetClaim.moveOutId.replace(/^DEP-SETTLE-/i, ''))) ||
        (targetSettle && (m.id === targetSettle.id.replace(/^DEP-SETTLE-/i, '') || m.id === (targetSettle as any).moveOutId)) ||
        (targetClaim?.unit && m.unit === targetClaim.unit && m.status !== 'refund_completed') ||
        m.cashRefundHandover
    );

    const updatedMoveOuts = rawState.moveOuts.map((m) => {
      if (m.id === claimOrMoveOutId || (targetMoveOut && m.id === targetMoveOut.id)) {
        const upMo: MobileMoveOut = {
          ...m,
          status: 'refund_completed' as const,
          settledAt: now,
          tenantConfirmedReceipt: true,
          tenantConfirmedAt: now,
          cashRefundHandover: m.cashRefundHandover
            ? { ...m.cashRefundHandover, status: 'confirmed' as const }
            : undefined,
        };
        moveOutsToPersist.push(upMo);
        return upMo;
      }
      return m;
    });

    const sideEffects = isDepositRefund ? applyMoveOutSettlementState(rawState, targetMoveOut) : {};

    const notif: MobileInAppNotification = {
      id: `notif-csh-${Date.now()}`,
      userId: targetClaim?.ownerId || targetMoveOut?.ownerId || undefined,
      ownerId: targetClaim?.ownerId || targetMoveOut?.ownerId || undefined,
      title: 'Cash Handover Verified & Settled ✓',
      body: `Cash payment receipt of ${formatCurrencyAmount(targetClaim?.amount || targetMoveOut?.netRefundAmount || 0, targetClaim?.currency || targetMoveOut?.currency)} has been verified and settled in ledger.`,
      category: 'bills',
      isRead: false,
      createdAt: now,
    };

    if (isFirebaseConfigured) {
      if (confirmedClaimToPersist) {
        setDoc(doc(db, 'cashClaims', claimOrMoveOutId), cleanFirestoreObject(confirmedClaimToPersist), { merge: true }).catch(console.warn);
      }
      if (txnStatusUpdateId) {
        setDoc(doc(db, 'payments', txnStatusUpdateId), cleanFirestoreObject({ status: 'paid', method: 'Cash Handover' }), { merge: true }).catch(console.warn);
      }
      if (txnToPersist) {
        setDoc(doc(db, 'payments', txnToPersist.id), cleanFirestoreObject(txnToPersist), { merge: true }).catch(console.warn);
      }
      if (invPaidUpdateId) {
        setDoc(doc(db, 'invoices', invPaidUpdateId), cleanFirestoreObject({ status: 'paid', paidAt: now, paymentMethodUsed: 'Cash Handover' }), { merge: true }).catch(console.warn);
      }
      settlementsToPersist.forEach((upSettle) => {
        setDoc(doc(db, 'depositSettlements', upSettle.id), cleanFirestoreObject(upSettle), { merge: true }).catch(console.warn);
      });
      moveOutsToPersist.forEach((upMo) => {
        setDoc(doc(db, 'moveouts', upMo.id), cleanFirestoreObject(upMo), { merge: true }).catch(console.warn);
      });
      if (isDepositRefund) {
        persistMoveOutSideEffects(sideEffects, rawState);
      }
      setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
    }

    setState((prev) => ({
      ...prev,
      cashClaims: updatedCashClaims,
      payments: updatedPayments,
      invoices: updatedInvoices,
      depositSettlements: updatedSettlements,
      moveOuts: updatedMoveOuts,
      ...sideEffects,
      notifications: [notif, ...prev.notifications],
    }));
  };

  const rejectCashClaim = (claimOrMoveOutId: string, reason?: string) => {
    const now = new Date().toISOString();
    const targetClaim = (rawState.cashClaims || []).find((c) => c.id === claimOrMoveOutId);
    const notif: MobileInAppNotification = {
      id: `notif-csh-rej-${Date.now()}`,
      userId: targetClaim?.claimedBy || targetClaim?.tenantId || targetClaim?.ownerId || undefined,
      ownerId: targetClaim?.ownerId || undefined,
      title: 'Cash Claim Declined',
      body: `Cash claim for Unit ${targetClaim?.unit || claimOrMoveOutId} declined: "${reason || 'Not received'}".`,
      category: 'bills',
      isRead: false,
      createdAt: now,
    };

    if (isFirebaseConfigured) {
      setDoc(
        doc(db, 'cashClaims', claimOrMoveOutId),
        {
          status: 'rejected',
          rejectionReason: reason || 'Cash handover not received',
        },
        { merge: true }
      ).catch(console.warn);
      setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
    }

    setState((prev) => {
      const updatedCashClaims = (prev.cashClaims || []).map((c) =>
        c.id === claimOrMoveOutId
          ? { ...c, status: 'rejected' as const, rejectionReason: reason || 'Cash handover not received' }
          : c
      );

      const updatedPayments = prev.payments.map((p) =>
        p.cashClaimId === claimOrMoveOutId || p.id === claimOrMoveOutId
          ? { ...p, status: 'disputed' as const, notes: `Cash handover contested: ${reason || 'Not received'}` }
          : p
      );

      const updatedMoveOuts = prev.moveOuts.map((m) => {
        if (m.id === claimOrMoveOutId || (targetClaim?.moveOutId && m.id === targetClaim.moveOutId) || m.cashRefundHandover) {
          return {
            ...m,
            status: 'disputed' as const,
            cashRefundHandover: m.cashRefundHandover
              ? { ...m.cashRefundHandover, status: 'rejected' as const, rejectedReason: reason || 'Discrepancy noted' }
              : undefined,
          };
        }
        return m;
      });

      return {
        ...prev,
        cashClaims: updatedCashClaims,
        payments: updatedPayments,
        moveOuts: updatedMoveOuts,
        notifications: [notif, ...prev.notifications],
      };
    });
  };

  const submitCashClaim = async (claimData: any): Promise<string> => {
    const numericAmount = Number(claimData?.amount);
    if (!numericAmount || isNaN(numericAmount) || numericAmount <= 0) {
      console.warn('[CashClaim] Handover amount must be greater than zero.');
      return '';
    }

    // Check for duplicate pending claim for the same invoice or settlement
    if (claimData.invoiceId) {
      const hasPending = (rawState.cashClaims || []).some(
        (c) => c.invoiceId === claimData.invoiceId && c.status === 'pending_confirmation'
      );
      if (hasPending) {
        console.warn('[CashClaim] A cash handover claim is already pending confirmation for this invoice.');
        return '';
      }
    }
    if (claimData.settlementId) {
      const hasPending = (rawState.cashClaims || []).some(
        (c) => c.settlementId === claimData.settlementId && c.status === 'pending_confirmation'
      );
      if (hasPending) {
        console.warn('[CashClaim] A cash handover claim is already pending confirmation for this deposit settlement.');
        return '';
      }
    }

    // Server-side validation via callable Cloud Function
    if (isFirebaseConfigured && user?.id) {
      try {
        const valFn = httpsCallable<any, any>(functions, 'validateCashClaim');
        await valFn({
          amount: numericAmount,
          invoiceId: claimData.invoiceId,
          settlementId: claimData.settlementId,
          direction: claimData.direction || 'inflow',
          claimedBy: claimData.claimedBy || user.id,
        });
      } catch (err: any) {
        const code = err?.code;
        if (code === 'already-exists' || code === 'invalid-argument' || code === 'failed-precondition') {
          console.warn('[CashClaim] Server validation failed:', err?.message);
          return '';
        }
        console.warn('validateCashClaim server notice, continuing with client-verified claim:', err);
      }
    }

    const claimId = claimData.id || `CSH-${Date.now().toString().slice(-6)}`;
    const now = new Date().toISOString();
    const normalizedCurrency = normalizeCurrencyCode(claimData.currency || DEFAULT_CURRENCY_SYMBOL);
    const txnId = `TXN-${claimId}`;

    const newClaim: MobileCashHandoverClaim = {
      id: claimId,
      direction: claimData.direction || 'inflow',
      type: claimData.type || 'rent',
      amount: numericAmount,
      currency: normalizedCurrency,
      ownerId: claimData.ownerId || '',
      tenantId: claimData.tenantId || '',
      tenantName: claimData.tenantName || 'Resident',
      unit: claimData.unit || 'Unit',
      propertyName: claimData.propertyName,
      propertyId: claimData.propertyId,
      invoiceId: claimData.invoiceId,
      settlementId: claimData.settlementId,
      moveOutId: claimData.moveOutId,
      transactionId: txnId,
      claimedBy: claimData.claimedBy || user?.id || '',
      claimedByRole: claimData.claimedByRole || (user?.role === 'tenant' ? 'tenant' : 'owner'),
      claimedByName: claimData.claimedByName || user?.displayName || 'Property Owner',
      claimedAt: now,
      handoverDate: claimData.handoverDate || now.split('T')[0],
      handoverLocation: claimData.handoverLocation || 'On-Site Handover',
      notes: claimData.notes,
      status: 'pending_confirmation',
    };

    const newTxn: MobilePaymentTransaction = {
      id: txnId,
      ownerId: newClaim.ownerId,
      tenant: newClaim.tenantName,
      tenantId: newClaim.tenantId,
      unit: newClaim.unit,
      propertyId: newClaim.propertyId,
      propertyName: newClaim.propertyName,
      amount: numericAmount,
      currency: normalizedCurrency,
      date: newClaim.handoverDate,
      dueDate: newClaim.handoverDate,
      direction: newClaim.direction,
      status: 'pending_confirmation',
      method: 'Cash (Handover)' as any,
      type: (newClaim.type === 'deposit_refund' ? 'deposit_refund' : newClaim.type === 'deposit' ? 'deposit' : 'rent') as any,
      invoiceId: newClaim.invoiceId,
      cashClaimId: claimId,
      notes: newClaim.notes,
    };

    const targetInvoice = claimData.invoiceId
      ? rawState.invoices.find((i) => i.id === claimData.invoiceId)
      : undefined;
    const invUpdatePayload = targetInvoice
      ? {
          status: 'pending_confirmation' as const,
          paymentMethodUsed: 'Cash (Handover)',
          paymentProofNotes: claimData.notes || undefined,
          paymentProofDate: now,
        }
      : null;

    const targetSettlement = (claimData.settlementId || claimData.moveOutId || claimData.unit)
      ? rawState.depositSettlements.find(
          (s) =>
            (claimData.settlementId &&
              (s.id === claimData.settlementId ||
                s.id === `DEP-SETTLE-${claimData.settlementId}` ||
                s.id.replace(/^DEP-SETTLE-/i, '') === (claimData.settlementId || '').replace(/^DEP-SETTLE-/i, ''))) ||
            (claimData.moveOutId &&
              (s.id === `DEP-SETTLE-${claimData.moveOutId}` || (s as any).moveOutId === claimData.moveOutId || s.id.replace(/^DEP-SETTLE-/i, '') === claimData.moveOutId)) ||
            (claimData.unit && (s.unit || '').toLowerCase().trim() === claimData.unit.toLowerCase().trim() && s.status !== 'refunded')
        )
      : undefined;

    const recipientUserId = newClaim.direction === 'outflow' ? newClaim.tenantId : newClaim.ownerId;
    const notif: MobileInAppNotification = {
      id: `notif-csh-sub-${Date.now()}`,
      userId: recipientUserId || undefined,
      ownerId: newClaim.ownerId || undefined,
      title: 'Cash Handover Confirmation Needed',
      body: `${newClaim.claimedByName} recorded a cash ${newClaim.direction === 'outflow' ? 'refund' : 'payment'} of ${formatCurrencyAmount(numericAmount, normalizedCurrency)} for Unit ${newClaim.unit}. Please verify receipt.`,
      category: 'bills',
      isRead: false,
      createdAt: now,
      relatedEntityId: claimId,
    };

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'cashClaims', newClaim.id), cleanFirestoreObject(newClaim), { merge: true }).catch(console.warn);
      setDoc(doc(db, 'payments', newTxn.id), cleanFirestoreObject(newTxn), { merge: true }).catch(console.warn);
      if (targetInvoice && invUpdatePayload) {
        setDoc(doc(db, 'invoices', targetInvoice.id), cleanFirestoreObject(invUpdatePayload), { merge: true }).catch(console.warn);
      }
      if (targetSettlement) {
        setDoc(
          doc(db, 'depositSettlements', targetSettlement.id),
          cleanFirestoreObject({
            status: 'awaiting_tenant_cash_confirmation',
            disbursementMethod: 'cash_handover',
            cashClaimId: claimId,
          }),
          { merge: true }
        ).catch(console.warn);
      }
      setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
    }

    setState((prev) => {
      const updatedMoveOuts = prev.moveOuts.map((m) => {
        if (m.id === claimData.moveOutId || (claimData.unit && m.unit === claimData.unit)) {
          return {
            ...m,
            cashRefundHandover: {
              claimedByName: newClaim.claimedByName,
              amount: numericAmount || m.netRefundAmount,
              currency: normalizedCurrency || m.currency,
              handoverDate: newClaim.handoverDate,
              handoverLocation: newClaim.handoverLocation,
              notes: newClaim.notes,
              status: 'pending_confirmation' as const,
            },
          };
        }
        return m;
      });

      return {
        ...prev,
        cashClaims: [newClaim, ...(prev.cashClaims || [])],
        payments: [newTxn, ...prev.payments.filter((p) => p.id !== txnId)],
        invoices: targetInvoice && invUpdatePayload
          ? prev.invoices.map((i) => (i.id === targetInvoice.id ? { ...i, ...invUpdatePayload } : i))
          : prev.invoices,
        depositSettlements: targetSettlement
          ? prev.depositSettlements.map((s) =>
              s.id === targetSettlement.id
                ? { ...s, status: 'awaiting_tenant_cash_confirmation' as any, disbursementMethod: 'cash_handover', cashClaimId: claimId }
                : s
            )
          : prev.depositSettlements,
        moveOuts: updatedMoveOuts,
        notifications: [notif, ...prev.notifications],
      };
    });

    return claimId;
  };

  const saveTenant = async (tenant: MobileTenantRecord, password?: string): Promise<string | void> => {
    const ownerIdToSet = tenant.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    let uid = tenant.id;
    const cleanEmail = (tenant.email || '').trim().toLowerCase();

    // Preserve existing account if user or tenant record already exists
    const existingUser = (state.users || []).find((u) => u.email?.trim().toLowerCase() === cleanEmail);
    const existingTenant = (state.tenants || []).find((t) => t.email?.trim().toLowerCase() === cleanEmail);
    if (existingUser?.id) {
      uid = existingUser.id;
    } else if (existingTenant?.id) {
      uid = existingTenant.id;
    }

    let tenantUserProfile: MobileUserProfile | null = null;
    if (cleanEmail && isFirebaseConfigured) {
      const pass = password || generateTempPassword();
      try {
        const createdUid = await createSecondaryAuthUser(cleanEmail, pass);
        if (createdUid) {
          uid = createdUid;
        }
      } catch (err: any) {
        console.warn('Firebase secondary user creation for tenant:', err?.message || err);
        if (err?.code === 'auth/email-already-in-use' && !existingUser?.id) {
          try {
            // Only this owner's own residents can be reused; an account that belongs to someone else's tree is not visible.
            const treeOwner = (role === 'owner' ? user?.id : (user as any)?.ownerId) || user?.id || '';
            const userSnap = await getDocs(query(collection(db, 'users'), where('ownerId', '==', treeOwner), where('role', '==', 'tenant'), where('email', '==', cleanEmail)));
            if (!userSnap.empty) {
              uid = userSnap.docs[0].id;
            }
          } catch (qErr) {
            console.warn('[saveTenant] Error querying existing user by email:', qErr);
          }
        }
      }
    }

    const tenantToSave: MobileTenantRecord = {
      ...tenant,
      id: uid,
      ownerId: ownerIdToSet,
      rating: existingTenant?.rating ?? tenant.rating ?? 5,
      kycStatus: existingTenant?.kycStatus || tenant.kycStatus || 'pending',
      kycDocuments: existingTenant?.kycDocuments || tenant.kycDocuments || [],
      history: existingTenant?.history || tenant.history || [],
      unitsRented: Array.from(new Set([...(existingTenant?.unitsRented || []), ...(tenant.unitsRented || []), tenant.unit].filter(Boolean))),
    };

    if (cleanEmail && isFirebaseConfigured) {
      tenantUserProfile = {
        id: uid,
        email: cleanEmail,
        displayName: tenant.name,
        role: 'tenant',
        phone: tenant.phone || '',
        ownerId: ownerIdToSet,
        ownerName: user?.displayName || 'Property Owner',
        status: tenant.status === 'invited' ? 'invited' : 'active',
        createdAt: existingUser?.createdAt || new Date().toISOString(),
      };
      setDoc(doc(db, 'users', uid), tenantUserProfile, { merge: true }).catch(console.warn);
      setDoc(doc(db, 'userClaimRequests', uid), {
        uid,
        role: 'tenant',
        ownerId: ownerIdToSet || null,
        requestedAt: new Date().toISOString(),
        processed: false,
      }).catch(console.warn);
    }

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'tenants', tenantToSave.id), tenantToSave, { merge: true }).catch(console.warn);
    }
    setState((prev) => {
      const exists = prev.tenants.some((t) => t.id === tenantToSave.id);
      const userExists = (prev.users || []).some((u) => u.id === uid || u.email?.toLowerCase() === cleanEmail);
      const updatedUsers = tenantUserProfile
        ? (userExists
            ? (prev.users || []).map((u) => (u.id === uid || u.email?.toLowerCase() === cleanEmail ? { ...u, ...tenantUserProfile } : u))
            : [...(prev.users || []), tenantUserProfile])
        : (prev.users || []);

      return {
        ...prev,
        tenants: exists
          ? prev.tenants.map((t) => (t.id === tenantToSave.id ? tenantToSave : t))
          : [tenantToSave, ...prev.tenants],
        users: updatedUsers,
      };
    });
    return uid;
  };

  const updateAgreement = (agreementId: string, updates: Partial<MobileAgreement>) => {
    const sanitizedUpdates = { ...updates };
    if ((sanitizedUpdates as any).status === 'awaiting_owner_signature') {
      sanitizedUpdates.status = 'pending_approval';
    }
    if (isFirebaseConfigured) {
      sanitizeAgreementForFirestore(sanitizedUpdates, agreementId)
        .then((prepared) => {
          setDoc(doc(db, 'agreements', agreementId), prepared, { merge: true }).catch(console.warn);
        })
        .catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      agreements: prev.agreements.map((a) => (a.id === agreementId ? { ...a, ...sanitizedUpdates } : a)),
    }));
  };

  const updateMoveOut = (moveOutId: string, updates: Partial<MobileMoveOut>) => {
    const isSettled = updates.status === 'settled' || updates.status === 'refund_completed';
    const target = rawState.moveOuts.find((m) => m.id === moveOutId);
    const sideEffects = isSettled ? applyMoveOutSettlementState(rawState, target, updates) : {};
    if (isFirebaseConfigured) {
      setDoc(doc(db, 'moveouts', moveOutId), cleanFirestoreObject(updates), { merge: true }).catch(console.warn);
      if (isSettled) {
        persistMoveOutSideEffects(sideEffects, rawState);
      }
    }
    setState((prev) => ({
      ...prev,
      moveOuts: prev.moveOuts.map((m) => (m.id === moveOutId ? { ...m, ...updates } : m)),
      ...sideEffects,
    }));
  };

  const addStaff = async (
    member: MobileStaffMember,
    password?: string
  ): Promise<{ uid: string; emailStatus?: 'sent' | 'failed'; birdStatus?: string; emailError?: string }> => {
    const ownerIdToSet = member.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    let uid = member.id;
    const cleanEmail = (member.email || '').trim().toLowerCase();
    let provisionedServerSide = false;
    let emailStatus: 'sent' | 'failed' | undefined;
    let birdStatus: string | undefined;
    let emailError: string | undefined;

    if (cleanEmail && isFirebaseConfigured) {
      const pass = password || generateTempPassword();
      try {
        const res: any = await httpsCallable<any, any>(functions, 'provisionTeamMember')({
          name: (member.name || '').trim(),
          email: cleanEmail,
          password: pass,
          role: 'staff',
          phone: (member.phone || '').trim(),
          ownerId: ownerIdToSet,
          ownerName: user?.displayName || 'Property Owner',
        });
        if (res?.data?.uid) {
          uid = res.data.uid;
          provisionedServerSide = true;
          emailStatus = res.data.emailStatus;
          birdStatus = res.data.birdStatus;
          emailError = res.data.emailError;
        }
      } catch (err: any) {
        console.warn('provisionTeamMember for staff failed, falling back to client auth:', err?.message || err);
        try {
          const createdUid = await createSecondaryAuthUser(cleanEmail, pass);
          if (createdUid) {
            uid = createdUid;
          }
        } catch (fallbackErr: any) {
          console.warn('Firebase secondary user creation for staff:', fallbackErr?.message || fallbackErr);
        }
      }
    }

    const memberToSave: MobileStaffMember = { ...member, id: uid, ownerId: ownerIdToSet };
    delete (memberToSave as any).tempPassword;

    if (cleanEmail && isFirebaseConfigured) {
      const staffProfile: MobileUserProfile = {
        id: uid,
        email: cleanEmail,
        displayName: member.name,
        role: 'staff',
        phone: member.phone || '',
        ownerId: ownerIdToSet,
        ownerName: user?.displayName || 'Property Owner',
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      setDoc(doc(db, 'users', uid), staffProfile, { merge: true }).catch(console.warn);
      if (!provisionedServerSide) {
        setDoc(doc(db, 'userClaimRequests', uid), {
          uid,
          role: 'staff',
          ownerId: ownerIdToSet || null,
          requestedAt: new Date().toISOString(),
          processed: false,
        }).catch(console.warn);
      }
    }

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'staff', memberToSave.id), memberToSave, { merge: true }).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      staff: [memberToSave, ...prev.staff.filter((s) => s.id !== memberToSave.id)],
    }));
    return { uid, emailStatus, birdStatus, emailError };
  };

  const saveManager = async (
    manager: MobilePropertyManager,
    password?: string
  ): Promise<{ uid: string; emailStatus?: 'sent' | 'failed'; birdStatus?: string; emailError?: string }> => {
    const ownerIdToSet = manager.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    let uid = manager.id;
    const cleanEmail = (manager.email || '').trim().toLowerCase();
    let provisionedServerSide = false;
    let emailStatus: 'sent' | 'failed' | undefined;
    let birdStatus: string | undefined;
    let emailError: string | undefined;

    if (cleanEmail && isFirebaseConfigured) {
      const pass = password || generateTempPassword();
      try {
        const res: any = await httpsCallable<any, any>(functions, 'provisionTeamMember')({
          name: (manager.name || '').trim(),
          email: cleanEmail,
          password: pass,
          role: 'manager',
          phone: (manager.phone || '').trim(),
          ownerId: ownerIdToSet,
          ownerName: manager.ownerName || user?.displayName || 'Property Owner',
        });
        if (res?.data?.uid) {
          uid = res.data.uid;
          provisionedServerSide = true;
          emailStatus = res.data.emailStatus;
          birdStatus = res.data.birdStatus;
          emailError = res.data.emailError;
        }
      } catch (err: any) {
        console.warn('provisionTeamMember for manager failed, falling back to client auth:', err?.message || err);
        try {
          const createdUid = await createSecondaryAuthUser(cleanEmail, pass);
          if (createdUid) {
            uid = createdUid;
          }
        } catch (fallbackErr: any) {
          console.warn('Firebase secondary user creation for manager:', fallbackErr?.message || fallbackErr);
        }
      }
    }

    const managerToSave: MobilePropertyManager = { ...manager, id: uid, ownerId: ownerIdToSet };
    delete (managerToSave as any).tempPassword;
    const assignedPropId = managerToSave.propertyId || managerToSave.assignedProperties?.[0];

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'propertyManagers', managerToSave.id), cleanFirestoreObject(managerToSave), { merge: true }).catch(console.warn);
      setDoc(doc(db, 'users', managerToSave.id), cleanFirestoreObject({
        id: managerToSave.id,
        displayName: managerToSave.name,
        email: managerToSave.email,
        phone: managerToSave.phone,
        role: 'manager',
        ownerId: ownerIdToSet,
        ownerName: managerToSave.ownerName,
        propertyId: managerToSave.propertyId,
        status: 'active',
        createdAt: new Date().toISOString(),
      }), { merge: true }).catch(console.warn);
      if (!provisionedServerSide) {
        setDoc(doc(db, 'userClaimRequests', managerToSave.id), {
          uid: managerToSave.id,
          role: 'manager',
          ownerId: ownerIdToSet || null,
          requestedAt: new Date().toISOString(),
          processed: false,
        }).catch(console.warn);
      }
      if (assignedPropId) {
        setDoc(doc(db, 'properties', assignedPropId), { assignedManagerId: managerToSave.id }, { merge: true }).catch(console.warn);
      }
    }
    setState((prev) => ({
      ...prev,
      propertyManagers: [managerToSave, ...prev.propertyManagers.filter((m) => m.id !== managerToSave.id)],
      properties: assignedPropId
        ? prev.properties.map((p) => (p.id === assignedPropId ? { ...p, assignedManagerId: managerToSave.id } : p))
        : prev.properties,
    }));
    return { uid, emailStatus, birdStatus, emailError };
  };

  const reassignManagerProperty = async (managerId: string, propertyId: string | null) => {
    const pmIdStr = String(managerId);
    const cleanPropId = propertyId ? String(propertyId) : '';

    setState((prev) => ({
      ...prev,
      propertyManagers: (prev.propertyManagers || []).map((m) =>
        m.id === pmIdStr
          ? {
              ...m,
              propertyId: cleanPropId || undefined,
              assignedProperties: cleanPropId ? [cleanPropId] : [],
            }
          : m
      ),
      properties: prev.properties.map((p) => {
        if (p.assignedManagerId === pmIdStr && p.id !== cleanPropId) {
          return { ...p, assignedManagerId: undefined };
        }
        if (cleanPropId && p.id === cleanPropId) {
          return { ...p, assignedManagerId: pmIdStr };
        }
        return p;
      }),
    }));

    if (isFirebaseConfigured) {
      try {
        await setDoc(
          doc(db, 'propertyManagers', pmIdStr),
          {
            propertyId: cleanPropId || null,
            assignedProperties: cleanPropId ? [cleanPropId] : [],
          },
          { merge: true }
        );
        const prevAssignedProps = state.properties.filter(
          (p) => p.assignedManagerId === pmIdStr && p.id !== cleanPropId
        );
        for (const p of prevAssignedProps) {
          await setDoc(doc(db, 'properties', p.id), { assignedManagerId: null }, { merge: true });
        }
        if (cleanPropId) {
          await setDoc(doc(db, 'properties', cleanPropId), { assignedManagerId: pmIdStr }, { merge: true });
        }
      } catch (err) {
        console.warn('Firestore reassignManagerProperty mobile error:', err);
      }
    }
  };

  const deleteManager = (managerId: string) => {
    if (isFirebaseConfigured) {
      deleteDoc(doc(db, 'propertyManagers', managerId)).catch(console.warn);
      deleteDoc(doc(db, 'users', managerId)).catch(console.warn);
      const affectedProps = state.properties.filter((p) => p.assignedManagerId === managerId);
      for (const p of affectedProps) {
        setDoc(doc(db, 'properties', p.id), { assignedManagerId: null }, { merge: true }).catch(console.warn);
      }
    }
    setState((prev) => ({
      ...prev,
      propertyManagers: prev.propertyManagers.filter((m) => m.id !== managerId),
      properties: prev.properties.map((p) =>
        p.assignedManagerId === managerId ? { ...p, assignedManagerId: undefined } : p
      ),
    }));
  };

  const recordManagerPayout = (payout: MobileManagerPayout) => {
    const ownerIdToSet = payout.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const payoutToSave: MobileManagerPayout = { ...payout, ownerId: ownerIdToSet };
    if (isFirebaseConfigured) {
      setDoc(doc(db, 'managerPayouts', payoutToSave.id), payoutToSave, { merge: true }).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      managerPayouts: [payoutToSave, ...prev.managerPayouts.filter((p) => p.id !== payoutToSave.id)],
    }));
  };

  const saveStaffSchedule = (item: MobileStaffScheduleItem) => {
    const ownerIdToSet = item.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const schedId = `SCHED-${Date.now()}`;
    const itemToSave: MobileStaffScheduleItem = { ...item, ownerId: ownerIdToSet };
    if (isFirebaseConfigured) {
      setDoc(doc(db, 'staffSchedules', schedId), itemToSave, { merge: true }).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      staffSchedules: [...prev.staffSchedules, itemToSave],
    }));
  };

  const deleteStaffSchedule = (id: string) => {
    if (isFirebaseConfigured) {
      deleteDoc(doc(db, 'staffSchedules', id)).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      staffSchedules: prev.staffSchedules.filter((s: any) => s.id !== id),
    }));
  };


  const updatePlanUsage = (updates: Partial<MobilePlanUsage>) => {
    setPlanConfig((prev) => ({
      ...prev,
      ...updates,
    }));
  };

  const markNotificationRead = (notifId: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === notifId ? { ...n, isRead: true } : n)),
    }));
  };

  const markAllNotificationsRead = () => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, isRead: true })),
    }));
  };

  const confirmOfflinePayment = async (paymentId: string): Promise<boolean> => {
    const now = new Date().toISOString();
    const targetPayment = rawState.payments.find((p) => p.id === paymentId);
    const notif: MobileInAppNotification = {
      id: `notif-${Date.now()}`,
      userId: targetPayment?.tenantId || undefined,
      ownerId: targetPayment?.ownerId || undefined,
      title: 'Payment Verified ✓',
      body: `Offline payment of ${formatCurrencyAmount(targetPayment?.amount || 0, targetPayment?.currency)} for Unit ${targetPayment?.unit} has been approved.`,
      category: 'bills',
      isRead: false,
      createdAt: now,
    };

    if (isFirebaseConfigured && targetPayment?.id) {
      try {
        await setDoc(
          doc(db, 'payments', targetPayment.id),
          {
            status: 'paid',
            audit: {
              ...((targetPayment as any).audit || {}),
              confirmedBy: user?.id || 'owner',
              confirmedByName: user?.displayName || 'Property Owner',
              confirmedAt: now,
            },
          },
          { merge: true }
        );
        if (targetPayment.invoiceId) {
          await setDoc(
            doc(db, 'invoices', targetPayment.invoiceId),
            { status: 'paid', paidAt: now },
            { merge: true }
          );
        }
        setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
      } catch (err: any) {
        console.error('Could not persist payment confirmation:', err);
        Alert.alert(
          'Save Failed',
          `Could not save the confirmation: ${err?.message || err}. Please try again.`
        );
        return false;
      }
    }

    setState((prev) => ({
      ...prev,
      payments: prev.payments.map((p) => (p.id === paymentId ? { ...p, status: 'paid' as const } : p)),
      invoices: prev.invoices.map((inv) =>
        inv.id === targetPayment?.invoiceId ? { ...inv, status: 'paid' as const, paidAt: now } : inv
      ),
      notifications: [notif, ...prev.notifications],
    }));
    return true;
  };

  const rejectOfflinePayment = (paymentId: string, reason: string) => {
    const now = new Date().toISOString();
    const targetPayment = rawState.payments.find((p) => p.id === paymentId);
    const notif: MobileInAppNotification = {
      id: `notif-${Date.now()}`,
      userId: targetPayment?.tenantId || undefined,
      ownerId: targetPayment?.ownerId || undefined,
      title: 'Payment Proof Rejected',
      body: `Payment proof for ${targetPayment?.unit} was contested: ${reason}. Please submit a valid UTR.`,
      category: 'bills',
      isRead: false,
      createdAt: now,
    };

    if (isFirebaseConfigured && targetPayment?.id) {
      setDoc(doc(db, 'payments', targetPayment.id), { status: 'failed', notes: reason }, { merge: true }).catch(console.warn);
      if (targetPayment.invoiceId) {
        setDoc(doc(db, 'invoices', targetPayment.invoiceId), { status: 'sent' }, { merge: true }).catch(console.warn);
      }
      setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
    }

    setState((prev) => ({
      ...prev,
      payments: prev.payments.map((p) => (p.id === paymentId ? { ...p, status: 'failed' as const, notes: reason } : p)),
      invoices: prev.invoices.map((inv) =>
        inv.id === targetPayment?.invoiceId ? { ...inv, status: 'sent' as const } : inv
      ),
      notifications: [notif, ...prev.notifications],
    }));
  };

  const savePaymentMethods = (methods: MobilePaymentMethodsConfig, ownerId?: string) => {
    setState((prev) => {
      // Update global paymentMethods (used by legacy code / owner-only sessions)
      const updated: MobileAppState = { ...prev, paymentMethods: methods };
      // If an ownerId is provided, also update ownerSettings[ownerId].paymentMethods for
      // real-time tenant-side resolution via state.ownerSettings[ownerId].paymentMethods
      if (ownerId) {
        updated.ownerSettings = {
          ...prev.ownerSettings,
          [ownerId]: {
            ...(prev.ownerSettings[ownerId] || { ownerId, planId: '', planName: '', planStatus: 'trialing', trialEndsAt: null, subscriptionEndsAt: null }),
            paymentMethods: methods,
          } as MobileOwnerSettings,
        };
      }
      return updated;
    });
    // Persist to Firestore so Web app (and other mobile sessions) see the update instantly
    if (isFirebaseConfigured && ownerId) {
      setDoc(doc(db, 'owners', ownerId), { paymentMethods: methods }, { merge: true }).catch(console.warn);
    }
  };

  const saveAnnouncement = (ann: MobileAnnouncement) => {
    const ownerIdToSet = ann.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    const annToSave: MobileAnnouncement = { ...ann, ownerId: ownerIdToSet };
    const shouldNotify = annToSave.status === 'published';
    const notif: MobileInAppNotification | null = shouldNotify
      ? {
          id: `notif-ann-${Date.now()}`,
          title: annToSave.title,
          body: annToSave.body,
          category: annToSave.category === 'emergency' ? 'system' : 'leases',
          isRead: false,
          createdAt: new Date().toISOString(),
          ownerId: ownerIdToSet,
          relatedEntityId: annToSave.id,
        }
      : null;

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'announcements', annToSave.id), cleanFirestoreObject(annToSave), { merge: true }).catch(console.warn);
      if (notif) {
        setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
      }
    }
    setState((prev) => {
      const exists = prev.announcements.some((a) => a.id === annToSave.id);
      const updated = exists ? prev.announcements.map((a) => (a.id === annToSave.id ? annToSave : a)) : [annToSave, ...prev.announcements];
      return {
        ...prev,
        announcements: updated,
        notifications: notif ? [notif, ...prev.notifications] : prev.notifications,
      };
    });
  };

  const togglePinAnnouncement = (id: string) => {
    const target = state.announcements.find((a) => a.id === id);
    if (isFirebaseConfigured && target) {
      setDoc(doc(db, 'announcements', id), { isPinned: !target.isPinned }, { merge: true }).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      announcements: prev.announcements.map((a) => (a.id === id ? { ...a, isPinned: !a.isPinned } : a)),
    }));
  };

  const archiveAnnouncement = (id: string) => {
    if (isFirebaseConfigured) {
      setDoc(doc(db, 'announcements', id), { status: 'archived' }, { merge: true }).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      announcements: prev.announcements.map((a) => (a.id === id ? { ...a, status: 'archived' as const } : a)),
    }));
  };

  const deleteAnnouncement = (id: string) => {
    if (isFirebaseConfigured) {
      deleteDoc(doc(db, 'announcements', id)).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      announcements: prev.announcements.filter((a) => a.id !== id),
    }));
  };

  const acknowledgeAnnouncement = (id: string, userId?: string) => {
    const target = rawState.announcements.find((a) => a.id === id);
    const uid = userId || user?.id || 'current-user';
    const nextAck = Array.from(new Set([...(target?.acknowledgedBy || []), uid]));

    setState((prev) => ({
      ...prev,
      announcements: prev.announcements.map((a) =>
        a.id === id
          ? { ...a, acknowledgedBy: nextAck }
          : a
      ),
    }));

    if (isFirebaseConfigured && target) {
      const updatedAnn = { ...target, acknowledgedBy: nextAck, updatedAt: new Date().toISOString() };
      setDoc(doc(db, 'announcements', id), cleanFirestoreObject(updatedAnn), { merge: true }).catch(() => {});
      const ackDocId = `${id}_${uid}`;
      setDoc(doc(db, 'announcementAcknowledgments', ackDocId), cleanFirestoreObject({
        announcementId: id,
        tenantId: uid,
        tenantEmail: user?.email,
        acknowledgedAt: new Date().toISOString(),
      }), { merge: true }).catch(console.warn);
    }
  };

  const sendTenancyRequest = (req: MobileTenancyRequest) => {
    let targetOwnerId = req.ownerId;
    if (!targetOwnerId) {
      const targetUnit = rawState.units.find((u) => u.id === req.unitId);
      const targetProp = rawState.properties.find((p) => p.id === req.propertyId || p.id === targetUnit?.propertyId);
      targetOwnerId = targetProp?.ownerId || (user?.role === 'owner' ? user.id : user?.ownerId) || '';
    }
    const reqToSave: MobileTenancyRequest = { ...req, ownerId: targetOwnerId };
    if (isFirebaseConfigured) {
      setDoc(doc(db, 'tenancyRequests', reqToSave.id), reqToSave, { merge: true }).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      tenancyRequests: [reqToSave, ...prev.tenancyRequests],
    }));
  };

  const updateTenancyRequest = (id: string, status: 'accepted' | 'declined' | 'cancelled') => {
    const now = new Date().toISOString();
    const targetReq = rawState.tenancyRequests.find((r) => r.id === id);

    if (isFirebaseConfigured) {
      setDoc(doc(db, 'tenancyRequests', id), cleanFirestoreObject({ status, respondedAt: now }), { merge: true }).catch(console.warn);
    }

    if (!targetReq) {
      setState((prev) => ({
        ...prev,
        tenancyRequests: prev.tenancyRequests.map((r) => (r.id === id ? { ...r, status, respondedAt: now } : r)),
      }));
      return;
    }

    const unitNum = targetReq.unitNumber || targetReq.unit || '';
    const propId = targetReq.propertyId;

    if (status === 'accepted') {
      const resolvedTenantId = targetReq.tenantId || user?.id || `TEN-${Date.now().toString().slice(-4)}`;
      const isOfflineDepCollected = Boolean((targetReq as any).offlineDepositCollected);
      const resolvedDepositStatus = isOfflineDepCollected
        ? 'paid'
        : ((targetReq as any).depositStatus || 'unpaid');
      const resolvedDepositAmount = targetReq.deposit || (targetReq.rent ? targetReq.rent * 2 : 0);

      const agreementId = `AG-${Date.now().toString().slice(-6)}`;
      const newAgreement: MobileAgreement = {
        id: agreementId,
        ownerId: targetReq.ownerId,
        ownerName: targetReq.ownerName,
        propertyId: targetReq.propertyId,
        propertyName: targetReq.propertyName,
        unit: unitNum,
        tenant: targetReq.tenantName,
        tenantId: resolvedTenantId,
        tenantEmail: targetReq.tenantEmail,
        tenantPhone: targetReq.tenantPhone,
        start: targetReq.leaseStart || now.split('T')[0],
        end: targetReq.leaseEnd || new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0],
        rent: targetReq.rent || 0,
        deposit: resolvedDepositAmount,
        depositStatus: resolvedDepositStatus as any,
        currency: targetReq.currency || DEFAULT_CURRENCY_SYMBOL,
        escalationPercent: 8,
        lockInMonths: 11,
        noticePeriodDays: 30,
        status: 'awaiting_tenant_upload',
        executionMode: targetReq.agreementFileName ? 'already_executed_offline' : 'digital_dispatch',
        initialAgreementName: targetReq.agreementFileName || 'Lease_Agreement.pdf',
        initialAgreementUrl: targetReq.agreementFileData || targetReq.agreementFileUrl || undefined,
        documentUrl: targetReq.agreementFileData || targetReq.agreementFileUrl || undefined,
        requireTenantId: targetReq.requireTenantId,
        requiredIdType: targetReq.requiredIdType,
        requiredIdTypes: targetReq.requiredIdTypes,
        requiredIdList: targetReq.requiredIdList,
        createdAt: now,
      };

      const offlineDepTxn: MobilePaymentTransaction | null =
        isOfflineDepCollected && resolvedDepositAmount > 0
          ? {
              id: `TXN-DEP-${Date.now().toString().slice(-6)}`,
              ownerId: targetReq.ownerId,
              tenant: targetReq.tenantName,
              tenantId: resolvedTenantId,
              unit: unitNum,
              propertyId: targetReq.propertyId,
              propertyName: targetReq.propertyName,
              amount: resolvedDepositAmount,
              currency: targetReq.currency || DEFAULT_CURRENCY_SYMBOL,
              date: now.split('T')[0],
              status: 'paid',
              method: 'Cash' as any,
              type: 'deposit',
              referenceNo: `OFFLINE-DEP-${agreementId}`,
              notes: `Security deposit collected offline prior to tenancy acceptance (${agreementId})`,
            }
          : null;

      const unitsToPersist: MobileUnit[] = [];
      const updatedUnits = rawState.units.map((u) => {
        if ((u.unitNumber === unitNum || u.id === targetReq.unitId) && (!propId || u.propertyId === propId)) {
          const upUnit: MobileUnit = {
            ...u,
            status: 'reserved' as const,
            currentTenantId: resolvedTenantId,
            tenant: newAgreement.tenant,
          };
          unitsToPersist.push(upUnit);
          return upUnit;
        }
        return u;
      });

      const tenantsToPersist: MobileTenantRecord[] = [];
      const updatedTenants = rawState.tenants.map((t) => {
        if (t.id === resolvedTenantId || (targetReq.tenantEmail && t.email?.toLowerCase() === targetReq.tenantEmail.toLowerCase())) {
          const currentUnits = t.unitsRented || [];
          const nextUnits = currentUnits.includes(unitNum) ? currentUnits : [...currentUnits, unitNum];
          const upTenant: MobileTenantRecord = {
            ...t,
            unit: (!t.unit || t.unit === 'Unassigned') ? unitNum : t.unit,
            unitsRented: nextUnits,
            propertyName: (!t.propertyName || t.propertyName === 'Unassigned') ? (targetReq.propertyName || t.propertyName) : t.propertyName,
            propertyId: (!t.propertyId) ? (targetReq.propertyId || t.propertyId) : t.propertyId,
            ownerId: (!t.ownerId) ? (targetReq.ownerId || t.ownerId) : t.ownerId,
          };
          tenantsToPersist.push(upTenant);
          return upTenant;
        }
        return t;
      });

      const notif: MobileInAppNotification = {
        id: `notif-req-acc-${Date.now()}`,
        userId: targetReq.ownerId || undefined,
        ownerId: targetReq.ownerId || undefined,
        title: 'Tenancy Offer Accepted! 🎉',
        body: `${targetReq.tenantName} accepted the offer for Unit ${unitNum}. Unit reserved. Awaiting signed lease upload.`,
        category: 'leases',
        isRead: false,
        createdAt: now,
        relatedEntityId: agreementId,
      };

      if (isFirebaseConfigured) {
        setDoc(doc(db, 'agreements', agreementId), cleanFirestoreObject(newAgreement), { merge: true }).catch(console.warn);
        if (offlineDepTxn) {
          setDoc(doc(db, 'payments', offlineDepTxn.id), cleanFirestoreObject(offlineDepTxn), { merge: true }).catch(console.warn);
        }
        unitsToPersist.forEach((upUnit) => {
          setDoc(doc(db, 'units', upUnit.id), cleanFirestoreObject(upUnit), { merge: true }).catch(console.warn);
        });
        tenantsToPersist.forEach((upTenant) => {
          setDoc(doc(db, 'tenants', upTenant.id), cleanFirestoreObject(upTenant), { merge: true }).catch(console.warn);
        });
        setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
      }

      setState((prev) => ({
        ...prev,
        tenancyRequests: prev.tenancyRequests.map((r) => (r.id === id ? { ...r, status, respondedAt: now } : r)),
        agreements: [newAgreement, ...prev.agreements],
        payments: offlineDepTxn ? [offlineDepTxn, ...prev.payments] : prev.payments,
        units: updatedUnits,
        tenants: updatedTenants,
        notifications: [notif, ...prev.notifications],
      }));
    } else if (status === 'declined' || status === 'cancelled') {
      const unitsToPersist: MobileUnit[] = [];
      const updatedUnits = rawState.units.map((u) => {
        const matchUnit = (u.unitNumber.toLowerCase() === unitNum.toLowerCase() || u.id === targetReq.unitId) && (!propId || u.propertyId === propId);
        if (matchUnit) {
          const upUnit: MobileUnit = {
            ...u,
            status: 'vacant' as const,
            currentTenantId: null,
            tenant: null,
          };
          unitsToPersist.push(upUnit);
          return upUnit;
        }
        return u;
      });

      const propsToPersist: { id: string; occupied: number }[] = [];
      const updatedProperties = rawState.properties.map((p) => {
        if (!propId || p.id === propId) {
          const occ = updatedUnits.filter((u) => u.propertyId === p.id && u.status === 'occupied').length;
          propsToPersist.push({ id: p.id, occupied: occ });
          return { ...p, occupied: occ };
        }
        return p;
      });

      const cleanTargetUnit = (unitNum || '').toLowerCase().trim();
      const agreementsToTerminate: string[] = [];
      const updatedAgreements = rawState.agreements.map((a) => {
        const matchesReq = (a as any).tenancyRequestId === targetReq.id;
        const aUnitClean = (a.unit || '').toLowerCase().trim();
        const matchesUnitTenant =
          ((cleanTargetUnit && aUnitClean === cleanTargetUnit) || (targetReq.unitId && a.unitId === targetReq.unitId)) &&
          (a.tenantId === targetReq.tenantId || (targetReq.tenantEmail && a.tenantEmail?.toLowerCase().trim() === targetReq.tenantEmail.toLowerCase().trim()));
        if (matchesReq || matchesUnitTenant) {
          agreementsToTerminate.push(a.id);
          return {
            ...a,
            status: 'terminated' as const,
          };
        }
        return a;
      });

      const invoicesToVoid: string[] = [];
      const updatedInvoices = rawState.invoices.map((inv) => {
        const matchesAg = updatedAgreements.some(
          (a) => (a.status === 'terminated' || a.status === 'cancelled') && (inv.leaseAgreementId === a.id || inv.id === a.depositInvoiceId)
        );
        const invUnitClean = (inv.unit || '').toLowerCase().trim();
        const matchesUnitTenant =
          cleanTargetUnit &&
          invUnitClean === cleanTargetUnit &&
          (inv.tenantId === targetReq.tenantId ||
            (inv.tenant && targetReq.tenantName && inv.tenant.toLowerCase().trim() === targetReq.tenantName.toLowerCase().trim()) ||
            (targetReq.tenantEmail && inv.tenantEmail?.toLowerCase().trim() === targetReq.tenantEmail.toLowerCase().trim())) &&
          (inv.status === 'sent' || inv.status === 'draft' || inv.status === 'pending_confirmation' || inv.status === 'overdue');
        if (matchesAg || matchesUnitTenant) {
          invoicesToVoid.push(inv.id);
          return {
            ...inv,
            status: 'void' as any,
          };
        }
        return inv;
      });

      const tenantsToPersist: MobileTenantRecord[] = [];
      const updatedTenants = rawState.tenants.map((t) => {
        if (t.id === targetReq.tenantId || (targetReq.tenantEmail && t.email?.toLowerCase().trim() === targetReq.tenantEmail.toLowerCase().trim())) {
          const tUnitClean = (t.unit || '').toLowerCase().trim();
          const nextUnits = (t.unitsRented || []).filter((uN) => (uN || '').toLowerCase().trim() !== cleanTargetUnit && uN !== targetReq.unitId);
          const isMatchUnit = (cleanTargetUnit && tUnitClean === cleanTargetUnit) || t.unit === targetReq.unitId;
          const remainingUnits = nextUnits.length > 0;

          const upTenant: MobileTenantRecord = {
            ...t,
            unitsRented: nextUnits,
            unit: isMatchUnit ? (remainingUnits ? nextUnits[0] : 'Unassigned') : t.unit,
            ownerId: remainingUnits ? t.ownerId : (t.ownerId === targetReq.ownerId ? '' : t.ownerId),
            propertyId: remainingUnits ? t.propertyId : (t.propertyId === targetReq.propertyId ? '' : t.propertyId),
            propertyName: remainingUnits ? t.propertyName : 'Unassigned',
            rent: remainingUnits ? t.rent : 0,
            deposit: remainingUnits ? t.deposit : 0,
          };
          tenantsToPersist.push(upTenant);
          return upTenant;
        }
        return t;
      });

      const notif: MobileInAppNotification = {
        id: `notif-req-dec-${Date.now()}`,
        userId: targetReq.ownerId || undefined,
        ownerId: targetReq.ownerId || undefined,
        title: status === 'cancelled' ? 'Tenancy Invitation Cancelled' : 'Tenancy Invitation Declined',
        body: `${targetReq.tenantName} ${status === 'cancelled' ? 'cancelled' : 'declined'} the invitation for Unit ${unitNum}. Unit has been returned to vacant, pending lease terminated, and pending invoices voided.`,
        category: 'leases',
        isRead: false,
        createdAt: now,
        relatedEntityId: targetReq.id,
      };

      if (isFirebaseConfigured) {
        unitsToPersist.forEach((upUnit) => {
          setDoc(doc(db, 'units', upUnit.id), cleanFirestoreObject(upUnit), { merge: true }).catch(console.warn);
        });
        propsToPersist.forEach((p) => {
          setDoc(doc(db, 'properties', p.id), { occupied: p.occupied }, { merge: true }).catch(console.warn);
        });
        agreementsToTerminate.forEach((agId) => {
          setDoc(doc(db, 'agreements', agId), { status: 'terminated' }, { merge: true }).catch(console.warn);
        });
        invoicesToVoid.forEach((invId) => {
          setDoc(doc(db, 'invoices', invId), { status: 'void' }, { merge: true }).catch(console.warn);
        });
        tenantsToPersist.forEach((upTenant) => {
          setDoc(doc(db, 'tenants', upTenant.id), cleanFirestoreObject(upTenant), { merge: true }).catch(console.warn);
        });
        setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
      }

      setState((prev) => ({
        ...prev,
        tenancyRequests: prev.tenancyRequests.map((r) => (r.id === id ? { ...r, status, respondedAt: now } : r)),
        units: updatedUnits,
        properties: updatedProperties,
        agreements: updatedAgreements,
        invoices: updatedInvoices,
        tenants: updatedTenants,
        notifications: [notif, ...prev.notifications],
      }));
    }
  };

  const submitEnquiry = async (data: Omit<MobilePropertyEnquiry, 'id' | 'createdAt' | 'status'>) => {
    const newEnquiry: MobilePropertyEnquiry = {
      ...data,
      id: `ENQ-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      status: 'new',
      createdAt: new Date().toISOString(),
    };

    const notifs: MobileInAppNotification[] = [];
    if (newEnquiry.ownerId) {
      notifs.push({
        id: `notif_${Date.now()}_owner_${newEnquiry.ownerId}`,
        userId: newEnquiry.ownerId,
        recipientId: newEnquiry.ownerId,
        ownerId: newEnquiry.ownerId,
        title: `New Enquiry: Unit ${newEnquiry.unitNumber}`,
        body: `${newEnquiry.prospectName} (${newEnquiry.prospectPhone}) submitted an enquiry for Unit ${newEnquiry.unitNumber} (${newEnquiry.propertyName}).`,
        category: 'leases',
        isRead: false,
        read: false,
        createdAt: new Date().toISOString(),
      });
    }
    if (newEnquiry.managerId) {
      notifs.push({
        id: `notif_${Date.now()}_mgr_${newEnquiry.managerId}`,
        userId: newEnquiry.managerId,
        recipientId: newEnquiry.managerId,
        ownerId: newEnquiry.ownerId,
        title: `New Enquiry: Unit ${newEnquiry.unitNumber}`,
        body: `${newEnquiry.prospectName} (${newEnquiry.prospectPhone}) submitted an enquiry for Unit ${newEnquiry.unitNumber} (${newEnquiry.propertyName}).`,
        category: 'leases',
        isRead: false,
        read: false,
        createdAt: new Date().toISOString(),
      });
    }

    if (isFirebaseConfigured) {
      await setDoc(doc(db, 'enquiries', newEnquiry.id), cleanFirestoreObject(newEnquiry), { merge: true }).catch(console.warn);
      for (const notif of notifs) {
        setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
      }
    }
    setState((prev) => ({
      ...prev,
      enquiries: [newEnquiry, ...(prev.enquiries || [])],
      notifications: [...notifs, ...(prev.notifications || [])],
    }));
  };

  const updateEnquiryStatus = async (
    id: string,
    status: 'new' | 'reviewed' | 'onboarded' | 'contacted' | 'archived'
  ) => {
    const updatedAt = new Date().toISOString();
    if (isFirebaseConfigured) {
      await setDoc(doc(db, 'enquiries', id), { status, updatedAt }, { merge: true }).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      enquiries: (prev.enquiries || []).map((e) =>
        e.id === id ? { ...e, status, updatedAt } : e
      ),
    }));
  };

  const approveSignedAgreement = async (
    agreementId: string,
    signatoryName?: string,
    notes?: string
  ): Promise<string> => {
    const targetAg = rawState.agreements.find((a) => a.id === agreementId);
    if (!targetAg) return '';

    const now = new Date().toISOString();
    const approverName = signatoryName || user?.displayName || targetAg.ownerName || 'Property Owner';
    const depAmount = targetAg.deposit || (targetAg.rent * 2) || 1000;
    const depositInvoiceId = targetAg.depositInvoiceId || `INV-DEP-${targetAg.id}`;

    const hasPaidDepositInvoice = rawState.invoices.some(
      (inv) =>
        inv.status === 'paid' &&
        ((inv.invoiceType === 'deposit' || (inv as any).type === 'deposit') &&
          (inv.id === depositInvoiceId ||
            inv.leaseAgreementId === targetAg.id ||
            (inv.unit === targetAg.unit && (!targetAg.propertyId || !inv.propertyId || inv.propertyId === targetAg.propertyId))))
    );
    const isDepositAlreadyPaid = targetAg.depositStatus === 'paid' || hasPaidDepositInvoice;

    if (isDepositAlreadyPaid) {
      const updatedAg: MobileAgreement = {
        ...targetAg,
        status: 'active',
        depositStatus: 'paid',
        approvedBy: approverName,
        approvedAt: now,
        counterSignatory: approverName,
        counterSignedAt: now,
        ...(notes ? { approvalNotes: notes } : {}),
        rejectionReason: undefined,
        rejectedAt: undefined,
      };

      const cleanUNum = (targetAg.unit || '').toLowerCase().trim();
      const targetUnit = rawState.units.find(
        (u) =>
          cleanUNum &&
          ((u.unitNumber || '').toLowerCase().trim() === cleanUNum || u.id.toLowerCase().trim() === cleanUNum) &&
          (!targetAg.propertyId || !u.propertyId || u.propertyId === targetAg.propertyId)
      );

      const propId = targetAg.propertyId;
      const occCount = propId
        ? rawState.units.filter((u) => {
            if (u.propertyId !== propId) return false;
            if (targetUnit && u.id === targetUnit.id) return true;
            return u.status === 'occupied';
          }).length
        : undefined;

      const cleanAgId = targetAg.id.replace(/[^a-zA-Z0-9_-]/g, '');
      const canonicalRentId = `INV-RENT-${cleanAgId}-M1`;
      const hasRentInv = rawState.invoices.some(
        (inv) => inv.id === canonicalRentId || (inv.leaseAgreementId === targetAg.id && inv.type === 'rent')
      );

      let m1RentInvoice: MobileInvoice | null = null;
      if (!hasRentInv && targetAg.rent > 0) {
        const nextMonthDate = new Date();
        nextMonthDate.setDate(1);
        nextMonthDate.setMonth(nextMonthDate.getMonth() + 1);
        m1RentInvoice = {
          id: canonicalRentId,
          ownerId: targetAg.ownerId,
          propertyId: targetAg.propertyId,
          tenant: targetAg.tenant,
          tenantId: targetAg.tenantId,
          unit: targetAg.unit,
          propertyName: targetAg.propertyName,
          amount: targetAg.rent,
          tax: 0,
          total: targetAg.rent,
          due: nextMonthDate.toISOString().split('T')[0],
          status: 'sent',
          currency: targetAg.currency || DEFAULT_CURRENCY_SYMBOL,
          type: 'rent',
          invoiceType: 'rent',
          leaseAgreementId: targetAg.id,
          items: [{ description: `Monthly Rent - Unit ${targetAg.unit}`, amount: targetAg.rent }],
          createdAt: now,
        };
      }

      const notif: MobileInAppNotification = {
        id: `notif-appr-${Date.now()}`,
        userId: targetAg.tenantId || undefined,
        ownerId: targetAg.ownerId || undefined,
        title: 'Lease Countersigned & Active! 🏡',
        body: `Your lease for Unit ${targetAg.unit} has been approved by ${approverName} (deposit already settled). Your residency is now active!`,
        category: 'leases',
        isRead: false,
        createdAt: now,
        relatedEntityId: targetAg.id,
      };

      if (isFirebaseConfigured) {
        setDoc(
          doc(db, 'agreements', targetAg.id),
          cleanFirestoreObject({
            ...updatedAg,
            rejectionReason: null,
            rejectedAt: null,
          }),
          { merge: true }
        ).catch(console.warn);
        if (targetUnit) {
          setDoc(
            doc(db, 'units', targetUnit.id),
            cleanFirestoreObject({
              status: 'occupied',
              tenant: targetAg.tenant,
              currentTenantId: targetAg.tenantId,
            }),
            { merge: true }
          ).catch(console.warn);
        }
        if (propId && occCount !== undefined) {
          setDoc(doc(db, 'properties', propId), { occupied: occCount }, { merge: true }).catch(console.warn);
        }
        if (m1RentInvoice) {
          setDoc(doc(db, 'invoices', m1RentInvoice.id), cleanFirestoreObject(m1RentInvoice), { merge: true }).catch(console.warn);
        }
        setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
      }

      setState((prev) => ({
        ...prev,
        agreements: prev.agreements.map((a) => (a.id === agreementId ? updatedAg : a)),
        units: targetUnit
          ? prev.units.map((u) =>
              u.id === targetUnit.id
                ? { ...u, status: 'occupied' as const, tenant: targetAg.tenant, currentTenantId: targetAg.tenantId }
                : u
            )
          : prev.units,
        properties:
          propId && occCount !== undefined
            ? prev.properties.map((p) => (p.id === propId ? { ...p, occupied: occCount } : p))
            : prev.properties,
        invoices: m1RentInvoice ? [m1RentInvoice, ...prev.invoices.filter((i) => i.id !== m1RentInvoice!.id)] : prev.invoices,
        notifications: [notif, ...prev.notifications],
      }));
      return depositInvoiceId;
    }

    const depInvoice: MobileInvoice = {
      id: depositInvoiceId,
      ownerId: targetAg.ownerId,
      propertyId: targetAg.propertyId,
      tenant: targetAg.tenant,
      tenantId: targetAg.tenantId,
      unit: targetAg.unit,
      propertyName: targetAg.propertyName,
      amount: depAmount,
      tax: 0,
      total: depAmount,
      due: new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0],
      status: 'sent',
      currency: targetAg.currency || DEFAULT_CURRENCY_SYMBOL,
      type: 'deposit',
      invoiceType: 'deposit',
      leaseAgreementId: targetAg.id,
      items: [{ description: `Refundable Security Deposit - Unit ${targetAg.unit}`, amount: depAmount }],
      createdAt: now,
    };

    const updatedAg: MobileAgreement = {
      ...targetAg,
      status: 'pending_deposit',
      depositInvoiceId,
      depositStatus: 'unpaid',
      approvedBy: approverName,
      approvedAt: now,
      counterSignatory: approverName,
      counterSignedAt: now,
      ...(notes ? { approvalNotes: notes } : {}),
      rejectionReason: undefined,
      rejectedAt: undefined,
    };

    const notif: MobileInAppNotification = {
      id: `notif-appr-${Date.now()}`,
      userId: targetAg.tenantId || undefined,
      ownerId: targetAg.ownerId || undefined,
      title: 'Lease Approved! Security Deposit Requested 📄',
      body: `Lease for Unit ${targetAg.unit} approved by ${approverName}. Please pay the refundable security deposit of ${formatCurrencyAmount(depAmount, targetAg.currency)} (${depositInvoiceId}) to complete move-in.`,
      category: 'leases',
      isRead: false,
      createdAt: now,
      relatedEntityId: targetAg.id,
    };

    if (isFirebaseConfigured) {
      setDoc(
        doc(db, 'agreements', targetAg.id),
        cleanFirestoreObject({
          ...updatedAg,
          rejectionReason: null,
          rejectedAt: null,
        }),
        { merge: true }
      ).catch(console.warn);
      setDoc(doc(db, 'invoices', depInvoice.id), cleanFirestoreObject(depInvoice), { merge: true }).catch(console.warn);
      setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
    }

    setState((prev) => ({
      ...prev,
      agreements: prev.agreements.map((a) => (a.id === agreementId ? updatedAg : a)),
      invoices: [depInvoice, ...prev.invoices.filter((i) => i.id !== depInvoice.id)],
      notifications: [notif, ...prev.notifications],
    }));
    return depositInvoiceId;
  };

  const rejectSignedAgreement = async (
    agreementId: string,
    reason: string
  ): Promise<void> => {
    const targetAg = rawState.agreements.find((a) => a.id === agreementId);
    if (!targetAg) return;
    const now = new Date().toISOString();

    const updatedAg: MobileAgreement = {
      ...targetAg,
      status: 'awaiting_tenant_upload',
      signedDocumentUrl: undefined,
      signedDocumentName: undefined,
      signedUploadedAt: undefined,
      rejectionReason: reason || 'Document requires corrections or re-signing.',
      rejectedAt: now,
    };

    const notif: MobileInAppNotification = {
      id: `notif-rej-${Date.now()}`,
      userId: targetAg.tenantId || undefined,
      ownerId: targetAg.ownerId || undefined,
      title: 'Signed Agreement Rejected by Landlord ⚠️',
      body: `Uploaded agreement for Unit ${targetAg.unit} was rejected by your landlord. Reason: "${reason || 'Please re-upload corrected document.'}". Please re-upload your document.`,
      category: 'leases',
      isRead: false,
      createdAt: now,
      relatedEntityId: targetAg.id,
    };

    if (isFirebaseConfigured) {
      setDoc(
        doc(db, 'agreements', targetAg.id),
        {
          status: 'awaiting_tenant_upload',
          signedDocumentUrl: null,
          signedDocumentName: null,
          signedUploadedAt: null,
          rejectionReason: reason || 'Document requires corrections or re-signing.',
          rejectedAt: now,
        },
        { merge: true }
      ).catch(console.warn);
      setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true }).catch(console.warn);
    }

    setState((prev) => ({
      ...prev,
      agreements: prev.agreements.map((a) => (a.id === agreementId ? updatedAg : a)),
      notifications: [notif, ...prev.notifications],
    }));
  };

  const requestLeaseRenewal = async (unit: string, tenantNotes?: string, propertyId?: string) => {
    const tenantRec = state.tenants.find((t) => t.unit === unit && (!propertyId || !t.propertyId || t.propertyId === propertyId));
    const agreement = state.agreements.find(
      (a) => a.unit === unit && (!propertyId || !a.propertyId || a.propertyId === propertyId) && (a.status === 'active' || (a.status as string) === 'signed' || a.status === 'pending_deposit')
    );
    const resolvedOwnerId = agreement?.ownerId || tenantRec?.ownerId || '';
    const tenantName = agreement?.tenant || tenantRec?.name || 'Resident';
    const leaseEnd = agreement?.renewalTerms?.newLeaseEnd || agreement?.end || tenantRec?.leaseEnd || 'Next Year';
    const effectiveRent = Number(agreement?.renewalTerms?.newRent || agreement?.rent || tenantRec?.rent) || 0;
    const daysLeft = leaseEnd && !isNaN(new Date(leaseEnd).getTime())
      ? Math.max(0, Math.ceil((new Date(leaseEnd).getTime() - Date.now()) / (1000 * 3600 * 24)))
      : 60;
    const effPropId = propertyId || agreement?.propertyId || tenantRec?.propertyId;
    const effPropName = tenantRec?.propertyName || (effPropId ? state.properties.find((p) => p.id === effPropId)?.name : '') || 'Residence Property';

    const renItem: MobileRenewalItem = {
      id: `REN-${effPropId ? effPropId.slice(-6) + '-' : ''}${unit}-${Date.now().toString().slice(-4)}`,
      unit,
      tenant: tenantName,
      tenantId: agreement?.tenantId || tenantRec?.id,
      ownerId: resolvedOwnerId,
      propertyId: effPropId,
      propertyName: effPropName,
      currency: agreement?.currency || tenantRec?.currency || DEFAULT_CURRENCY_SYMBOL,
      currentRent: effectiveRent,
      leaseEnd,
      daysLeft,
      status: 'renewal_requested',
      requestedAt: new Date().toISOString(),
      tenantNotes,
    };

    const notif: MobileInAppNotification = {
      id: `notif_${Date.now()}_o`,
      userId: resolvedOwnerId,
      title: 'Tenant Requested Lease Renewal',
      body: `${tenantName} has requested to renew their lease for Unit ${unit} (${effPropName}). Review terms and propose renewal terms.`,
      category: 'leases',
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      renewals: [
        ...(prev.renewals || []).filter((r) => !(r.unit === unit && (!effPropId || !r.propertyId || r.propertyId === effPropId))),
        renItem,
      ],
      notifications: resolvedOwnerId ? [notif, ...(prev.notifications || [])] : prev.notifications,
    }));

    if (isFirebaseConfigured) {
      const docKey = effPropId ? `${effPropId}_${unit}` : unit;
      setDoc(doc(db, 'renewals', docKey), cleanFirestoreObject(renItem), { merge: true }).catch(console.warn);
      if (docKey !== unit) {
        deleteDoc(doc(db, 'renewals', unit)).catch(() => {});
      }
      if (resolvedOwnerId) {
        setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif)).catch(console.warn);
      }
    }
  };

  const offerLeaseRenewal = async (
    unit: string,
    terms: {
      currentRent: number;
      percentageIncrease: number;
      proposedRent: number;
      termMonths: number;
      newLeaseStart: string;
      newLeaseEnd: string;
      ownerNotes?: string;
      ownerAgreementFileUrl?: string | null;
      ownerAgreementFileName?: string | null;
      ownerAgreementFileSize?: number | null;
      currency?: string;
      propertyId?: string;
    }
  ) => {
    const effPropId = terms.propertyId;
    const tenantRec = state.tenants.find((t) => t.unit === unit && (!effPropId || !t.propertyId || t.propertyId === effPropId));
    const agreement = state.agreements.find(
      (a) => a.unit === unit && (!effPropId || !a.propertyId || a.propertyId === effPropId) && (a.status === 'active' || a.status === 'pending_approval' || a.status === 'pending_deposit')
    );
    const resolvedTenantId = agreement?.tenantId || tenantRec?.id || '';
    const tenantName = agreement?.tenant || tenantRec?.name || 'Resident';
    const rentIncreaseAmount = Math.max(0, terms.proposedRent - terms.currentRent);
    const effectiveLeaseEnd = agreement?.renewalTerms?.newLeaseEnd || agreement?.end || tenantRec?.leaseEnd || '';
    const daysLeft = effectiveLeaseEnd && !isNaN(new Date(effectiveLeaseEnd).getTime())
      ? Math.max(0, Math.ceil((new Date(effectiveLeaseEnd).getTime() - Date.now()) / (1000 * 3600 * 24)))
      : 60;
    const renewalCurrency = terms.currency || agreement?.currency || tenantRec?.currency || DEFAULT_CURRENCY_SYMBOL;
    const resolvedPropId = effPropId || agreement?.propertyId || tenantRec?.propertyId;

    const updatedItem: MobileRenewalItem = {
      id: `REN-${resolvedPropId ? resolvedPropId.slice(-6) + '-' : ''}${unit}-${Date.now().toString().slice(-4)}`,
      unit,
      tenant: tenantName,
      tenantId: resolvedTenantId,
      ownerId: agreement?.ownerId || tenantRec?.ownerId,
      propertyId: resolvedPropId,
      propertyName: tenantRec?.propertyName || agreement?.propertyName,
      currentRent: terms.currentRent,
      percentageIncrease: terms.percentageIncrease,
      proposedRent: terms.proposedRent,
      currency: renewalCurrency,
      rentIncreaseAmount,
      termMonths: terms.termMonths,
      leaseEnd: effectiveLeaseEnd,
      newLeaseStart: terms.newLeaseStart,
      newLeaseEnd: terms.newLeaseEnd,
      daysLeft,
      status: 'renewal_offered',
      offeredAt: new Date().toISOString(),
      ownerNotes: terms.ownerNotes,
      ownerAgreementFileUrl: terms.ownerAgreementFileUrl || null,
      ownerAgreementFileName: terms.ownerAgreementFileName || null,
      ownerAgreementFileSize: terms.ownerAgreementFileSize || null,
    };

    const notif: MobileInAppNotification = {
      id: `notif_${Date.now()}_t`,
      userId: resolvedTenantId,
      title: 'Lease Renewal Offer Received',
      body: `Your landlord proposed renewal terms (+${terms.percentageIncrease}%: ${formatCurrencyAmount(terms.proposedRent, renewalCurrency)}/mo) for Unit ${unit}. Please review and sign.`,
      category: 'leases',
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      renewals: [
        ...(prev.renewals || []).filter(
          (r) => !(r.unit === unit && (!resolvedPropId || !r.propertyId || r.propertyId === resolvedPropId))
        ),
        updatedItem,
      ],
      notifications: [notif, ...(prev.notifications || [])],
    }));

    if (isFirebaseConfigured) {
      const docKey = resolvedPropId ? `${resolvedPropId}_${unit}` : unit;
      setDoc(doc(db, 'renewals', docKey), cleanFirestoreObject(updatedItem), { merge: true }).catch(console.warn);
      if (docKey !== unit) {
        deleteDoc(doc(db, 'renewals', unit)).catch(() => {});
      }
      if (resolvedTenantId) {
        setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif)).catch(console.warn);
      }
    }
  };

  const submitTenantSignedRenewal = async (
    unit: string,
    fileData: string,
    fileName: string,
    fileSize?: number,
    propertyId?: string
  ) => {
    const existingRenewal = (state.renewals || []).find(
      (r) => r.unit === unit && (!propertyId || !r.propertyId || r.propertyId === propertyId)
    );
    if (!existingRenewal) return;

    const tenantRec = state.tenants.find((t) => t.unit === unit && (!propertyId || !t.propertyId || t.propertyId === propertyId));
    const agreement = state.agreements.find(
      (a) => a.unit === unit && (!propertyId || !a.propertyId || a.propertyId === propertyId) && (a.status === 'active' || (a.status as string) === 'signed' || a.status === 'pending_deposit')
    );
    const resolvedOwnerId = agreement?.ownerId || tenantRec?.ownerId || existingRenewal.ownerId || '';
    const tenantName = agreement?.tenant || tenantRec?.name || 'Resident';
    const effPropId = propertyId || existingRenewal.propertyId || agreement?.propertyId || tenantRec?.propertyId;

    const updatedItem: MobileRenewalItem = {
      ...existingRenewal,
      status: 'signed_by_tenant',
      tenantSignedFileUrl: fileData,
      tenantSignedFileName: fileName,
      tenantSignedFileSize: fileSize || null,
      tenantSignedAt: new Date().toISOString(),
    };

    const ownerNotif: MobileInAppNotification = {
      id: `notif_${Date.now()}_o`,
      userId: resolvedOwnerId,
      title: 'Tenant Signed Renewal Agreement!',
      body: `${tenantName} has signed and uploaded the renewal agreement for Unit ${unit}. Please review and approve.`,
      category: 'leases',
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      renewals: (prev.renewals || []).map((r) =>
        r.unit === unit && (!effPropId || !r.propertyId || r.propertyId === effPropId) ? updatedItem : r
      ),
      notifications: resolvedOwnerId ? [ownerNotif, ...(prev.notifications || [])] : prev.notifications,
    }));

    if (isFirebaseConfigured) {
      const docKey = effPropId ? `${effPropId}_${unit}` : unit;
      setDoc(doc(db, 'renewals', docKey), cleanFirestoreObject(updatedItem), { merge: true }).catch(console.warn);
      if (docKey !== unit) {
        deleteDoc(doc(db, 'renewals', unit)).catch(() => {});
      }
      if (resolvedOwnerId) {
        setDoc(doc(db, 'notifications', ownerNotif.id), cleanFirestoreObject(ownerNotif)).catch(console.warn);
      }
    }
  };

  const respondToLeaseRenewal = async (
    unit: string,
    decision: 'accepted' | 'rejected',
    feedback?: string,
    propertyId?: string
  ) => {
    const existingRenewal = (state.renewals || []).find(
      (r) => r.unit === unit && (!propertyId || !r.propertyId || r.propertyId === propertyId)
    );
    if (!existingRenewal) return;

    const tenantRec = state.tenants.find((t) => t.unit === unit && (!propertyId || !t.propertyId || t.propertyId === propertyId));
    const agreement = state.agreements.find(
      (a) => a.unit === unit && (!propertyId || !a.propertyId || a.propertyId === propertyId) && (a.status === 'active' || (a.status as string) === 'signed' || a.status === 'pending_deposit')
    );
    const resolvedOwnerId = agreement?.ownerId || tenantRec?.ownerId || existingRenewal.ownerId || '';
    const tenantName = agreement?.tenant || tenantRec?.name || 'Resident';
    const effPropId = propertyId || existingRenewal.propertyId || agreement?.propertyId || tenantRec?.propertyId;

    if (decision === 'accepted') {
      const newRent = existingRenewal.proposedRent || existingRenewal.currentRent || agreement?.rent || 0;
      const newEnd = existingRenewal.newLeaseEnd || agreement?.end || '';
      const effectiveStart = existingRenewal.newLeaseStart || agreement?.end || '';

      const updatedRenewal: MobileRenewalItem = {
        ...existingRenewal,
        status: 'accepted',
        respondedAt: new Date().toISOString(),
        tenantNotes: feedback,
      };

      let updatedAgreements = state.agreements;
      if (agreement) {
        const renewedAg: MobileAgreement = {
          ...agreement,
          end: newEnd,
          rent: newRent,
          renewalTerms: {
            effectiveDate: effectiveStart,
            previousRent: existingRenewal.currentRent || agreement.rent,
            newRent,
            percentageIncrease: existingRenewal.percentageIncrease || 0,
            newLeaseEnd: newEnd,
            acceptedAt: new Date().toISOString(),
            ownerNotes: existingRenewal.ownerNotes,
          },
        };
        updatedAgreements = state.agreements.map((a) => (a.id === agreement.id ? renewedAg : a));
      }

      const updatedTenants = state.tenants.map((t) =>
        t.unit === unit && (!effPropId || !t.propertyId || t.propertyId === effPropId)
          ? { ...t, leaseEnd: newEnd, rent: newRent }
          : t
      );

      const unitObj = state.units.find(
        (u) => (u.unitNumber === unit || u.id === unit) && (!effPropId || !u.propertyId || u.propertyId === effPropId)
      );
      const updatedUnits = state.units.map((u) =>
        u.id === unitObj?.id ? { ...u, rent: newRent } : u
      );

      const renCurr = existingRenewal.currency || agreement?.currency || tenantRec?.currency || DEFAULT_CURRENCY_SYMBOL;
      const renRentStr = formatCurrencyAmount(newRent, renCurr);

      const ownerNotif: MobileInAppNotification = {
        id: `notif_${Date.now()}_o`,
        userId: resolvedOwnerId,
        title: 'Lease Renewal Accepted!',
        body: `${tenantName} has accepted the lease renewal terms for Unit ${unit} at ${renRentStr}/mo (effective ${effectiveStart}).`,
        category: 'leases',
        isRead: false,
        createdAt: new Date().toISOString(),
      };

      const tenantNotif: MobileInAppNotification = {
        id: `notif_${Date.now()}_t`,
        userId: existingRenewal.tenantId || tenantRec?.id || '',
        title: 'Lease Renewal Confirmed',
        body: `You accepted the renewal terms for Unit ${unit}. New lease end: ${newEnd} (Rent: ${renRentStr}/mo).`,
        category: 'leases',
        isRead: false,
        createdAt: new Date().toISOString(),
      };

      setState((prev) => ({
        ...prev,
        agreements: updatedAgreements,
        tenants: updatedTenants,
        units: updatedUnits,
        renewals: (prev.renewals || []).map((r) =>
          r.unit === unit && (!effPropId || !r.propertyId || r.propertyId === effPropId) ? updatedRenewal : r
        ),
        notifications: [
          ...(resolvedOwnerId ? [ownerNotif] : []),
          ...(existingRenewal.tenantId || tenantRec?.id ? [tenantNotif] : []),
          ...(prev.notifications || []),
        ],
      }));

      if (isFirebaseConfigured) {
        const docKey = effPropId ? `${effPropId}_${unit}` : unit;
        setDoc(doc(db, 'renewals', docKey), cleanFirestoreObject(updatedRenewal), { merge: true }).catch(console.warn);
        if (docKey !== unit) {
          deleteDoc(doc(db, 'renewals', unit)).catch(() => {});
        }
        if (agreement) {
          setDoc(doc(db, 'agreements', agreement.id), { end: newEnd, rent: newRent }, { merge: true }).catch(console.warn);
        }
        if (resolvedOwnerId) {
          setDoc(doc(db, 'notifications', ownerNotif.id), cleanFirestoreObject(ownerNotif)).catch(console.warn);
        }
        if (existingRenewal.tenantId || tenantRec?.id) {
          setDoc(doc(db, 'notifications', tenantNotif.id), cleanFirestoreObject(tenantNotif)).catch(console.warn);
        }
      }
    } else {
      // Rejected
      const updatedRenewal: MobileRenewalItem = {
        ...existingRenewal,
        status: 'rejected',
        respondedAt: new Date().toISOString(),
        tenantNotes: feedback,
      };

      const ownerNotif: MobileInAppNotification = {
        id: `notif_${Date.now()}_o`,
        userId: resolvedOwnerId,
        title: 'Lease Renewal Declined',
        body: `${tenantName} has declined the renewal offer for Unit ${unit}.${feedback ? ` Reason: "${feedback}"` : ''}`,
        category: 'leases',
        isRead: false,
        createdAt: new Date().toISOString(),
      };

      const tenantNotif: MobileInAppNotification = {
        id: `notif_${Date.now()}_t`,
        userId: existingRenewal.tenantId || tenantRec?.id || '',
        title: 'Lease Renewal Offer Declined',
        body: `You declined the lease renewal offer for Unit ${unit}. Your existing lease end date remains in effect.`,
        category: 'leases',
        isRead: false,
        createdAt: new Date().toISOString(),
      };

      setState((prev) => ({
        ...prev,
        renewals: (prev.renewals || []).map((r) =>
          r.unit === unit && (!effPropId || !r.propertyId || r.propertyId === effPropId) ? updatedRenewal : r
        ),
        notifications: [
          ...(resolvedOwnerId ? [ownerNotif] : []),
          ...(existingRenewal.tenantId || tenantRec?.id ? [tenantNotif] : []),
          ...(prev.notifications || []),
        ],
      }));

      if (isFirebaseConfigured) {
        const docKey = effPropId ? `${effPropId}_${unit}` : unit;
        setDoc(doc(db, 'renewals', docKey), cleanFirestoreObject(updatedRenewal), { merge: true }).catch(console.warn);
        if (docKey !== unit) {
          deleteDoc(doc(db, 'renewals', unit)).catch(() => {});
        }
        if (resolvedOwnerId) {
          setDoc(doc(db, 'notifications', ownerNotif.id), cleanFirestoreObject(ownerNotif)).catch(console.warn);
        }
        if (existingRenewal.tenantId || tenantRec?.id) {
          setDoc(doc(db, 'notifications', tenantNotif.id), cleanFirestoreObject(tenantNotif)).catch(console.warn);
        }
      }
    }
  };

  const approveLeaseRenewal = async (unit: string, propertyId?: string) => {
    const existingRenewal = (rawState.renewals || []).find(
      (r) => r.unit === unit && (!propertyId || !r.propertyId || r.propertyId === propertyId)
    );
    if (!existingRenewal) return;

    const now = new Date().toISOString();
    const tenantRec = rawState.tenants.find((t) => t.unit === unit && (!propertyId || !t.propertyId || t.propertyId === propertyId));
    const currentAgreement = rawState.agreements.find(
      (a) => a.unit === unit && (!propertyId || !a.propertyId || a.propertyId === propertyId) && (a.status === 'active' || a.status === 'pending_approval' || a.status === 'pending_deposit')
    );
    const resolvedOwnerId = currentAgreement?.ownerId || tenantRec?.ownerId || existingRenewal.ownerId || '';
    const tenantName = currentAgreement?.tenant || tenantRec?.name || 'Resident';
    const tenantId = currentAgreement?.tenantId || tenantRec?.id || existingRenewal.tenantId || '';
    const newRent = existingRenewal.proposedRent || existingRenewal.currentRent || currentAgreement?.rent || 0;
    const newStart = existingRenewal.newLeaseStart || currentAgreement?.end || '';
    const newEnd = existingRenewal.newLeaseEnd || '';
    const effPropId = propertyId || existingRenewal.propertyId || currentAgreement?.propertyId || tenantRec?.propertyId || 'prop-1';

    const renewalTermsPayload = {
      previousRent: currentAgreement?.rent || existingRenewal.currentRent || newRent,
      newRent,
      percentageIncrease: existingRenewal.percentageIncrease || 0,
      newLeaseStart: newStart,
      newLeaseEnd: newEnd,
      termMonths: existingRenewal.termMonths || 12,
      renewedAt: now,
    };

    const updatedRenewal: MobileRenewalItem = {
      ...existingRenewal,
      status: 'accepted',
      ownerApprovedAt: now,
    };

    const renewalAgId = `AG-REN-${Math.floor(1000 + Math.random() * 9000)}`;
    const renewalAgreement: MobileAgreement = {
      id: renewalAgId,
      ownerId: resolvedOwnerId,
      ownerName: currentAgreement?.ownerName || 'Property Owner',
      propertyId: effPropId,
      propertyName: currentAgreement?.propertyName || tenantRec?.propertyName || 'Palm Residency',
      unit,
      tenant: tenantName,
      tenantId,
      tenantEmail: currentAgreement?.tenantEmail || tenantRec?.email,
      tenantPhone: currentAgreement?.tenantPhone || tenantRec?.phone,
      executionMode: 'digital_dispatch',
      signedDocumentUrl: existingRenewal.tenantSignedFileUrl || undefined,
      signedDocumentName: existingRenewal.tenantSignedFileName || `Renewal_Agreement_${unit}.pdf`,
      signedUploadedAt: existingRenewal.tenantSignedAt,
      start: newStart,
      end: newEnd,
      rent: newRent,
      deposit: currentAgreement?.deposit || tenantRec?.deposit || 0,
      currency: currentAgreement?.currency || tenantRec?.currency || existingRenewal.currency || DEFAULT_CURRENCY_SYMBOL,
      escalationPercent: existingRenewal.percentageIncrease || 8,
      lockInMonths: 11,
      noticePeriodDays: 30,
      status: 'active',
      ...({ isRenewal: true, previousAgreementId: currentAgreement?.id } as any),
      renewalTerms: renewalTermsPayload as any,
      createdAt: now,
    };

    const unitObj = rawState.units.find(
      (u) => (u.unitNumber === unit || u.id === unit) && (!effPropId || !u.propertyId || u.propertyId === effPropId)
    );

    const updatedTenants = rawState.tenants.map((t) =>
      t.id === tenantId || (t.unit === unit && (!effPropId || t.propertyId === effPropId))
        ? { ...t, rent: newRent, leaseEnd: newEnd }
        : t
    );

    const updatedUnits = rawState.units.map((u) =>
      u.id === unitObj?.id
        ? { ...u, rent: newRent }
        : u
    );

    const updatedAgreements = [
      ...rawState.agreements
        .filter((a) => a.id !== renewalAgId)
        .map((a) =>
          currentAgreement && a.id === currentAgreement.id
            ? { ...a, renewalTerms: renewalTermsPayload as any }
            : a
        ),
      renewalAgreement,
    ];

    const tenantNotif: MobileInAppNotification = {
      id: `notif_${Date.now()}_t`,
      userId: tenantId,
      title: 'Lease Renewal Finalized & Active! 🎉',
      body: `Your landlord has approved and activated your lease renewal for Unit ${unit}. Extended through ${newEnd} at ${formatCurrencyAmount(newRent, renewalAgreement.currency)}/mo.`,
      category: 'leases',
      isRead: false,
      createdAt: now,
    };

    setState((prev) => ({
      ...prev,
      agreements: updatedAgreements,
      tenants: updatedTenants,
      units: updatedUnits,
      renewals: (prev.renewals || []).map((r) =>
        r.unit === unit && (!effPropId || !r.propertyId || r.propertyId === effPropId) ? updatedRenewal : r
      ),
      notifications: tenantId ? [tenantNotif, ...(prev.notifications || [])] : prev.notifications,
    }));

    if (isFirebaseConfigured) {
      const docKey = effPropId ? `${effPropId}_${unit}` : unit;
      setDoc(doc(db, 'agreements', renewalAgId), cleanFirestoreObject(renewalAgreement), { merge: true }).catch(console.warn);
      if (currentAgreement) {
        setDoc(
          doc(db, 'agreements', currentAgreement.id),
          cleanFirestoreObject({ renewalTerms: renewalTermsPayload }),
          { merge: true }
        ).catch(console.warn);
      }
      setDoc(doc(db, 'renewals', docKey), cleanFirestoreObject(updatedRenewal), { merge: true }).catch(console.warn);
      if (docKey !== unit) {
        deleteDoc(doc(db, 'renewals', unit)).catch(() => {});
      }
      if (unitObj) {
        setDoc(doc(db, 'units', unitObj.id), { rent: newRent }, { merge: true }).catch(console.warn);
      }
      if (tenantId) {
        setDoc(doc(db, 'tenants', tenantId), { rent: newRent, leaseEnd: newEnd }, { merge: true }).catch(console.warn);
        setDoc(doc(db, 'notifications', tenantNotif.id), cleanFirestoreObject(tenantNotif)).catch(console.warn);
      }
    }
  };

  const createPlatformSupportTicket = async (
    ticket: Omit<MobilePlatformSupportTicket, 'id' | 'createdAt' | 'status'> & { id?: string }
  ): Promise<MobilePlatformSupportTicket> => {
    const fullTicket: MobilePlatformSupportTicket = {
      ...ticket,
      id: ticket.id || `TKT-${Math.floor(10000 + Math.random() * 90000)}`,
      status: 'open',
      createdAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      platformSupport: [fullTicket, ...(prev.platformSupport || [])],
    }));

    if (isFirebaseConfigured) {
      try {
        await setDoc(doc(db, 'platformSupport', fullTicket.id), fullTicket);
      } catch (err) {
        console.warn('Firestore createPlatformSupportTicket error:', err);
      }
    }

    return fullTicket;
  };

  const resolvePlatformSupportTicket = async (ticketId: string, reply?: string): Promise<void> => {
    const now = new Date().toISOString();
    const resolutionNotes = reply || 'Resolved by Property Owner';
    setState((prev) => ({
      ...prev,
      platformSupport: (prev.platformSupport || []).map((t) =>
        t.id === ticketId
          ? {
              ...t,
              status: 'resolved',
              resolvedAt: now,
              resolvedBy: 'owner',
              resolutionNotes,
              ...(reply ? { reply } : {}),
            }
          : t
      ),
    }));

    if (isFirebaseConfigured) {
      try {
        await setDoc(
          doc(db, 'platformSupport', ticketId),
          cleanFirestoreObject({
            status: 'resolved',
            resolvedAt: now,
            resolvedBy: 'owner',
            resolutionNotes,
            ...(reply ? { reply } : {}),
          }),
          { merge: true }
        );
      } catch (err) {
        console.warn('Firestore resolvePlatformSupportTicket error:', err);
      }
    }
  };

  const saveReview = async (review: MobileTenantReview): Promise<void> => {
    const now = new Date().toISOString();
    const ownerLabel = (review as any).owner || review.ownerName || 'Property Owner';
    const byLabel = review.by || (review as any).tenantName || 'Verified Resident';
    const textBody = review.text || (review as any).comment || '';

    const fullReview: MobileTenantReview = {
      ...review,
      id: review.id || `rev-${Date.now()}`,
      ...({ owner: ownerLabel } as any),
      ownerName: (review as any).ownerName || ownerLabel,
      by: byLabel,
      tenantName: (review as any).tenantName || byLabel,
      text: textBody,
      comment: (review as any).comment || textBody,
      createdAt: review.createdAt || now,
    };

    const isUpdate = (rawState.reviews || []).some((r) => r.id === fullReview.id);
    const notif: MobileInAppNotification | null =
      !isUpdate && fullReview.ownerId
        ? {
            id: `notif-rev-${Date.now()}`,
            userId: fullReview.ownerId,
            ownerId: fullReview.ownerId,
            title: `New ${fullReview.rating}★ Tenant Review`,
            body: `${byLabel} left a review${fullReview.propertyName ? ` for ${fullReview.propertyName}` : ''}: "${textBody.slice(0, 80)}${textBody.length > 80 ? '...' : ''}"`,
            category: 'leases',
            isRead: false,
            createdAt: now,
            relatedEntityId: fullReview.id,
          }
        : null;

    setState((prev) => ({
      ...prev,
      reviews: [fullReview, ...(prev.reviews || []).filter((r) => r.id !== fullReview.id)],
      notifications: notif ? [notif, ...prev.notifications] : prev.notifications,
    }));

    if (isFirebaseConfigured) {
      try {
        await setDoc(doc(db, 'reviews', fullReview.id), cleanFirestoreObject(fullReview), { merge: true });
        if (notif) {
          await setDoc(doc(db, 'notifications', notif.id), cleanFirestoreObject(notif), { merge: true });
        }
      } catch (err) {
        console.warn('Firestore saveReview error:', err);
      }
    }
  };

  const savePlatformInvoice = async (invoice: MobilePlatformInvoice) => {
    setState((prev) => ({
      ...prev,
      platformInvoices: [invoice, ...(prev.platformInvoices || []).filter((i) => i.id !== invoice.id)],
    }));
    if (isFirebaseConfigured) {
      try {
        await setDoc(doc(db, 'platformInvoices', invoice.id), invoice, { merge: true });
      } catch (err) {
        console.warn('Firestore savePlatformInvoice error:', err);
      }
    }
  };

  const saveOwnerSettings = async (ownerId: string, settings: Partial<MobileOwnerSettings>) => {
    setState((prev) => ({
      ...prev,
      ownerSettings: {
        ...prev.ownerSettings,
        [ownerId]: {
          ...(prev.ownerSettings[ownerId] || {}),
          ...settings,
          ownerId,
        } as MobileOwnerSettings,
      },
    }));
    if (isFirebaseConfigured) {
      try {
        await setDoc(doc(db, 'owners', ownerId), settings, { merge: true });
      } catch (err) {
        console.warn('Firestore saveOwnerSettings sync error:', err);
      }
    }
  };

  const isOwnerPlanActive = (ownerId?: string): boolean => {
    const targetOwner = ownerId;
    if (!targetOwner) return false;

    // Check if owner has an active/paid platform invoice
    const hasPaidInvoice = (state.platformInvoices || []).some(
      (inv) =>
        inv.status === 'paid' &&
        inv.ownerId === targetOwner &&
        (!inv.periodEnd || new Date(inv.periodEnd).getTime() > Date.now())
    );
    if (hasPaidInvoice) return true;

    // Check specific ownerSettings
    const settings = state.ownerSettings[targetOwner];

    if (settings) {
      if (settings.planStatus === 'active') {
        if (!settings.subscriptionEndsAt) return true;
        return new Date(settings.subscriptionEndsAt).getTime() > Date.now();
      }
      if (settings.planStatus === 'trialing') {
        const dynamicTrialDays = typeof state.defaultTrialDays === 'number'
          ? state.defaultTrialDays
          : 14;
        if (dynamicTrialDays === 0) return false;
        if (!settings.trialEndsAt) return true;
        return new Date(settings.trialEndsAt).getTime() > Date.now();
      }
      if (settings.planStatus === 'expired' || settings.planStatus === 'past_due') {
        return false;
      }
    }

    // Dynamic global trial policy
    const dynamicTrialDays = typeof state.defaultTrialDays === 'number'
      ? state.defaultTrialDays
      : 14;
    return dynamicTrialDays > 0;
  };

  const logCommunication = async (entry: Omit<MobileCommunicationLog, 'id' | 'createdAt'>): Promise<string> => {
    const logId = `COMM-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    
    // Accurate initial delivery status based on requested channels
    const wantsInApp = entry.channels.includes('in_app');
    const wantsEmail = entry.channels.includes('email');
    const wantsSms = entry.channels.includes('sms');

    const deliveryStatus: MobileCommunicationLog['deliveryStatus'] = {
      inApp: wantsInApp ? 'delivered' : 'not_requested',
      email: wantsEmail ? (entry.recipientContact?.email ? 'delivered' : 'skipped') : 'not_requested',
      sms: wantsSms ? (entry.recipientContact?.phone ? 'delivered' : 'skipped') : 'not_requested',
    };

    let smsSid: string | undefined = entry.smsSid;
    let emailMessageId: string | undefined = entry.emailMessageId;
    let errorMessage: string | undefined = entry.errorMessage;

    // Check cloud comms gateway configuration
    const hasBird = Boolean(state.commsConfig?.birdConnected);
    const hasSg = Boolean(hasBird || state.commsConfig?.sendgridKey);
    const hasTw = Boolean(hasBird || (state.commsConfig?.twilioSid && state.commsConfig?.twilioAuthToken));

    if (isFirebaseConfigured && (wantsEmail || wantsSms)) {
      if ((wantsEmail && hasSg) || (wantsSms && hasTw)) {
        try {
          const sendFn = httpsCallable<any, any>(functions, 'sendReminderNotification');
          const channelParam = (wantsEmail && hasSg && wantsSms && hasTw)
            ? 'both'
            : (wantsSms && hasTw)
            ? 'sms'
            : 'email';

          const res = await sendFn({
            targetUserId: entry.recipientId,
            title: entry.title,
            message: entry.body,
            channel: channelParam,
            targetPhone: (wantsSms && hasTw) ? entry.recipientContact?.phone : undefined,
            targetEmail: (wantsEmail && hasSg) ? entry.recipientContact?.email : undefined,
            commsConfig: state.commsConfig,
          });

          if (wantsEmail && hasSg) {
            const statusStr = String(res.data?.emailStatus || '');
            deliveryStatus.email = statusStr.includes('delivered') ? 'delivered' : 'failed';
            emailMessageId = res.data?.emailMessageId;
          }
          if (wantsSms && hasTw) {
            const statusStr = String(res.data?.smsStatus || '');
            deliveryStatus.sms = statusStr.includes('delivered') ? 'delivered' : 'failed';
            smsSid = res.data?.smsSid;
          }
        } catch (err: any) {
          console.warn('External comms dispatch error:', err);
          if (wantsEmail && hasSg) deliveryStatus.email = 'failed';
          if (wantsSms && hasTw) deliveryStatus.sms = 'failed';
          errorMessage = err?.message || 'Dispatch failed';
        }
      }
    }

    // In-App Notification dispatch
    if (wantsInApp) {
      const notifId = `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const notifItem: MobileInAppNotification = {
        id: notifId,
        title: entry.title,
        body: entry.body,
        category: entry.category === 'maintenance' ? 'repairs' : entry.category === 'leasing' ? 'leases' : 'bills',
        isRead: false,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        notifications: [notifItem, ...(prev.notifications || [])],
      }));
      if (isFirebaseConfigured) {
        setDoc(doc(db, 'notifications', notifId), notifItem).catch(console.warn);
      }
    }

    const fullLog: MobileCommunicationLog = {
      ...entry,
      id: logId,
      createdAt: new Date().toISOString(),
      deliveryStatus,
      smsSid,
      emailMessageId,
      errorMessage,
    };

    if (isFirebaseConfigured) {
      await setDoc(doc(db, 'communicationLogs', logId), fullLog).catch(console.warn);
    }

    setState((prev) => ({
      ...prev,
      communicationLogs: [fullLog, ...(prev.communicationLogs || [])],
    }));

    return logId;
  };

  const saveCommsConfig = async (config: Partial<MobileCommsConfig>): Promise<void> => {
    setState((prev) => ({
      ...prev,
      commsConfig: {
        ...prev.commsConfig,
        ...config,
      },
    }));
    if (isFirebaseConfigured) {
      // Secrets must go through the server: platformConfig/comms is readable by every signed-in user.
      try {
        await httpsCallable<any, any>(functions, 'savePlatformCommsAndEvents')({ commsConfig: config });
      } catch (err) {
        console.warn('savePlatformCommsAndEvents failed, saving non-secret settings only:', err);
        const { twilioAuthToken, sendgridKey, birdApiKey, whatsappAccessToken, whatsappWebhookVerifyToken, geminiApiKey, ...safe } = config as any;
        await setDoc(doc(db, 'platformConfig', 'comms'), { commsConfig: safe }, { merge: true }).catch(console.warn);
      }
    }
  };

  const updateAgreementAutopay = async (
    agreementId: string,
    autopayData: Partial<NonNullable<MobileAgreement['autopay']>>
  ): Promise<void> => {
    const targetAg = rawState.agreements.find((a) => a.id === agreementId);
    if (!targetAg) return;
    const updatedAutopay = {
      ...(targetAg.autopay || {}),
      ...autopayData,
      updatedAt: new Date().toISOString(),
    };
    const updatedAg: MobileAgreement = {
      ...targetAg,
      autopay: updatedAutopay as any,
    };
    if (isFirebaseConfigured) {
      setDoc(doc(db, 'agreements', targetAg.id), cleanFirestoreObject({ autopay: updatedAutopay }), { merge: true }).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      agreements: prev.agreements.map((a) => (a.id === agreementId ? updatedAg : a)),
    }));
  };

  const cancelAgreementAutopay = async (agreementId: string): Promise<void> => {
    await updateAgreementAutopay(agreementId, {
      status: 'cancelled',
      updatedAt: new Date().toISOString(),
    });
  };

  const updateOwnerAutopay = async (
    ownerId: string,
    mandateData: Partial<NonNullable<MobileOwnerSettings['subscriptionMandate']>>
  ): Promise<void> => {
    const existingSettings = rawState.ownerSettings[ownerId] || {
      ownerId,
      planId: '',
      planName: '',
      planStatus: 'active',
      trialEndsAt: null,
      subscriptionEndsAt: null,
    };
    const updatedMandate = {
      ...(existingSettings.subscriptionMandate || {}),
      ...mandateData,
      updatedAt: new Date().toISOString(),
    };
    const updatedSettings: MobileOwnerSettings = {
      ...existingSettings,
      autoRenew: mandateData.autoRenew !== undefined ? mandateData.autoRenew : existingSettings.autoRenew,
      cancelsAtPeriodEnd: mandateData.autoRenew !== undefined ? !mandateData.autoRenew : existingSettings.cancelsAtPeriodEnd,
      subscriptionMandate: updatedMandate as any,
    };
    if (isFirebaseConfigured) {
      setDoc(
        doc(db, 'owners', ownerId),
        cleanFirestoreObject({
          autoRenew: updatedSettings.autoRenew,
          cancelsAtPeriodEnd: updatedSettings.cancelsAtPeriodEnd,
          subscriptionMandate: updatedMandate,
        }),
        { merge: true }
      ).catch(console.warn);
    }
    setState((prev) => ({
      ...prev,
      ownerSettings: {
        ...prev.ownerSettings,
        [ownerId]: updatedSettings,
      },
    }));
  };

  const cancelOwnerAutopay = async (ownerId: string): Promise<void> => {
    await updateOwnerAutopay(ownerId, {
      status: 'cancelled',
      autoRenew: false,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <MobileAppDataContext.Provider
      value={{
        state,
        planUsage,
        saveProperty,
        saveUnit,
        deleteUnit,
        saveAgreement,
        saveAgreementTemplate,
        deleteAgreementTemplate,
        deleteAgreement,
        deleteTenancyRequest,
        addAgreement: saveAgreement,
        updateAgreement,
        saveInvoice,
        markInvoicePaid,
        waiveInvoiceLateFee,
        updateLateFeeSettings,
        savePayment,
        recordPayment: savePayment,
        confirmOfflinePayment,
        rejectOfflinePayment,
        savePaymentMethods,
        saveAnnouncement,
        togglePinAnnouncement,
        archiveAnnouncement,
        deleteAnnouncement,
        acknowledgeAnnouncement,
        sendTenancyRequest,
        updateTenancyRequest,
        submitEnquiry,
        updateEnquiryStatus,
        saveTicket,
        updateTicket,
        sendStaffPaymentReminder,
        saveMoveOut,
        addMoveOut: saveMoveOut,
        updateMoveOut,
        createDepositSettlement,
        completeDepositPayout,
        confirmCashClaim,
        rejectCashClaim,
        submitCashClaim,
        saveTenant,
        addTenant: saveTenant,
        addStaff,
        saveManager,
        deleteManager,
        reassignManagerProperty,
        recordManagerPayout,
        saveStaffSchedule,
        deleteStaffSchedule,
        updatePlanUsage,
        markNotificationRead,
        markAllNotificationsRead,
        createPlatformSupportTicket,
        resolvePlatformSupportTicket,
        saveReview,
        savePlatformInvoice,
        saveOwnerSettings,
        isOwnerPlanActive,
        approveSignedAgreement,
        rejectSignedAgreement,
        requestLeaseRenewal,
        offerLeaseRenewal,
        submitTenantSignedRenewal,
        respondToLeaseRenewal,
        approveLeaseRenewal,
        saveDepositSettlement,
        respondToDepositSettlement,
        confirmRefundReceipt,
        logCommunication,
        saveCommsConfig,
        selectedTenantUnitId,
        setSelectedTenantUnitId,
        updateAgreementAutopay,
        cancelAgreementAutopay,
        updateOwnerAutopay,
        cancelOwnerAutopay,
      }}
    >
      {children}
    </MobileAppDataContext.Provider>
  );
};

export const useMobileAppData = () => {
  const context = useContext(MobileAppDataContext);
  if (!context) {
    throw new Error('useMobileAppData must be used within a MobileAppDataProvider');
  }
  return context;
};
