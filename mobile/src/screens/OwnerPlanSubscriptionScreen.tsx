import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  TextInput,
  Platform,
  KeyboardAvoidingView,
  Share,
} from 'react-native';
import { Modal } from '../components/Modal';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Header } from '../components/Header';
import { ScreenStatusBar } from '../components/ScreenStatusBar';
import { ScreenContainer } from '../components/ScreenContainer';
import { PropithubIcon, PropithubLogo } from '../components/PropithubLogo';
import { MobilePlatformInvoiceDocument, buildPlatformInvoiceHtml } from '../components/MobilePlatformInvoiceDocument';
import { useMobileTheme } from '../context/MobileThemeContext';
import { useMobileAppData } from '../context/MobileAppDataContext';
import { useMobileAuth } from '../context/MobileAuthContext';
import { useMobileCurrency } from '../context/MobileCurrencyContext';
import { usePlanLimits } from '../hooks/usePlanLimits';
import { isIndiaOwner, sortGatewaysByRegion } from '../lib/gatewayDefaults';
import { MobilePlan, MobilePlatformInvoice, ListingBoostPlan, DEFAULT_BOOST_PLANS } from '../types';
import { doc, setDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../lib/firebase';
import { dispatchSubscriptionReceiptEmail } from '../lib/receiptMailer';
import {
  launchStripePayment,
  launchRazorpayPayment,
  launchEasebuzzPayment,
  launchPayPalPayment,
} from '../lib/payments';

interface Props {
  onProfilePress?: () => void;
  onNavigate?: (key: string) => void;
  onBack?: () => void;
}

export const OwnerPlanSubscriptionScreen: React.FC<Props> = ({
  onProfilePress,
  onNavigate,
  onBack,
}) => {
  const { colors, isDark } = useMobileTheme();
  const { state, savePlatformInvoice, saveOwnerSettings, updateOwnerAutopay, cancelOwnerAutopay, saveUnit } = useMobileAppData();
  const { user, updateUserProfile } = useMobileAuth();
  const { convert, format } = useMobileCurrency();
  const {
    ownerId,
    ownerSettings,
    hasActivePaidSubscription,
    isTrial,
    trialEnds,
    daysLeft,
    isExpired,
    isInitialTrialDropout,
    purgeScheduledAt,
    purgeDaysLeft,
    currentPlan,
    currentPlanName,
    usage,
  } = usePlanLimits();

  const [activeTab, setActiveTab] = useState<'plans' | 'invoices'>('plans');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [isChangeModalOpen, setIsChangeModalOpen] = useState(false);
  const [isChangePaymentMethodOpen, setIsChangePaymentMethodOpen] = useState(false);
  const [selectedPlanName, setSelectedPlanName] = useState<string>('Growth');
  const [selectedGateway, setSelectedGateway] = useState<'stripe' | 'razorpay' | 'paypal' | 'easebuzz'>('easebuzz');
  const [selectedNewGateway, setSelectedNewGateway] = useState<'stripe' | 'razorpay' | 'paypal' | 'easebuzz'>('stripe');
  const [isGatewayDropdownOpen, setIsGatewayDropdownOpen] = useState(false);
  const [isNewGatewayDropdownOpen, setIsNewGatewayDropdownOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<MobilePlatformInvoice | null>(null);
  const [mandateRzpSubMode, setMandateRzpSubMode] = useState<'card' | 'upi'>('card');
  const [mandateUpiId, setMandateUpiId] = useState('');
  const [mandateBankName] = useState('HDFC Bank');
  const [mandateAccountNum, setMandateAccountNum] = useState('');
  const [mandatePaypalEmail, setMandatePaypalEmail] = useState(user?.email || '');
  const [mandateConsentChecked, setMandateConsentChecked] = useState(true);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 600);
  }, []);

  // Listing Boost / Spotlight Pass State
  const [buyingBoostPlan, setBuyingBoostPlan] = useState<ListingBoostPlan | null>(null);
  const [boostGateway, setBoostGateway] = useState<'stripe' | 'razorpay' | 'paypal' | 'easebuzz'>('stripe');
  const [isProcessingBoost, setIsProcessingBoost] = useState(false);

  const isBoostPassActive = Boolean(
    ownerSettings?.popularBoostUntil &&
    new Date(ownerSettings.popularBoostUntil).getTime() > Date.now()
  );

  const boostPassDaysRemaining = isBoostPassActive && ownerSettings?.popularBoostUntil
    ? Math.max(1, Math.ceil((new Date(ownerSettings.popularBoostUntil).getTime() - Date.now()) / 86400000))
    : 0;

  const boostPlans: ListingBoostPlan[] = useMemo(() => {
    return (state.boostPlans && state.boostPlans.length > 0)
      ? state.boostPlans.filter((bp: ListingBoostPlan) => bp.isActive !== false)
      : DEFAULT_BOOST_PLANS;
  }, [state.boostPlans]);

  // Available billing gateways detected from SuperAdmin config
  const availableGateways = useMemo(() => {
    const list: Array<{
      key: 'stripe' | 'razorpay' | 'paypal' | 'easebuzz';
      title: string;
      shortTitle: string;
      description: string;
      icon: string;
      badge: string;
      badgeColor: string;
      badgeBg: string;
    }> = [];

    const g = state.platformGateways;

    if (g?.stripe?.enabled !== false) {
      list.push({
        key: 'stripe',
        title: 'Credit / Debit Card',
        shortTitle: 'Credit / Debit Card',
        description: 'Instant SSL-encrypted card payment in USD',
        icon: 'credit-card',
        badge: 'Global Cards',
        badgeColor: '#4F46E5',
        badgeBg: '#EEF2FF',
      });
    }

    if (g?.razorpay?.enabled !== false) {
      list.push({
        key: 'razorpay',
        title: 'Razorpay',
        shortTitle: 'Razorpay',
        description: 'Domestic settlement via UPI, Cards, Netbanking',
        icon: 'credit-card',
        badge: 'UPI & Cards',
        badgeColor: '#16A34A',
        badgeBg: '#DCFCE7',
      });
    }

    if (g?.paypal?.enabled !== false) {
      list.push({
        key: 'paypal',
        title: 'PayPal',
        shortTitle: 'PayPal',
        description: 'Authorize with PayPal balance or linked cards',
        icon: 'globe',
        badge: 'International',
        badgeColor: '#2563EB',
        badgeBg: '#EFF6FF',
      });
    }

    if (g?.easebuzz?.enabled !== false) {
      list.push({
        key: 'easebuzz',
        title: 'Easebuzz Online (UPI, Cards & NetBanking)',
        shortTitle: 'Easebuzz',
        description: 'Instant Indian payment gateway with 100+ payment modes',
        icon: 'shield',
        badge: 'Instant UPI',
        badgeColor: '#059669',
        badgeBg: '#ECFDF5',
      });
    }

    return sortGatewaysByRegion(list, isIndiaOwner(user as any, state.properties as any));
  }, [state.platformGateways, user, state.properties]);

  // Keep selectedGateway in sync with regional default
  const regionalDefaultGateway = availableGateways[0]?.key;
  React.useEffect(() => {
    if (regionalDefaultGateway && !availableGateways.some((gw) => gw.key === selectedGateway)) {
      setSelectedGateway(regionalDefaultGateway);
    }
  }, [availableGateways, regionalDefaultGateway, selectedGateway]);
  React.useEffect(() => {
    if (regionalDefaultGateway) {
      setSelectedGateway(regionalDefaultGateway);
    }
  }, [regionalDefaultGateway]);

  // Commercial plans from state (excluding archived / trial-only) - sorted ascending by price
  const commercialPlans = useMemo(() => {
    return (state.plans || [])
      .filter((p) => !p.isArchived && !p.isTrialOnly && p.id !== 'free_trial')
      .sort((a, b) => a.price - b.price);
  }, [state.plans]);

  const currentTier = useMemo(
    () => commercialPlans.find((p) => currentPlan?.name && p.name.toLowerCase() === currentPlan.name.toLowerCase()) || null,
    [commercialPlans, currentPlan?.name],
  );
  const otherTiers = useMemo(() => commercialPlans.filter((p) => p !== currentTier), [commercialPlans, currentTier]);

  // Owner's platform invoices
  const myInvoices = useMemo(() => {
    return (state.platformInvoices || []).filter(
      (inv) =>
        inv.ownerId === ownerId ||
        (user?.id && inv.ownerId === user.id) ||
        (user?.email && inv.ownerEmail?.toLowerCase() === user.email.toLowerCase())
    );
  }, [state.platformInvoices, ownerId, user]);

  const targetPlanObj = useMemo(() => {
    return (
      commercialPlans.find((p) => p.name.toLowerCase() === selectedPlanName.toLowerCase()) ||
      commercialPlans[0]
    );
  }, [commercialPlans, selectedPlanName]);

  const annualDiscount = state.annualDiscountPercent ?? 20;

  const effectivePrice = useMemo(() => {
    if (!targetPlanObj) return 0;
    const base = targetPlanObj.price;
    if (billingCycle === 'annual') {
      const multiplier = (100 - annualDiscount) / 100;
      return Math.round(base * 12 * multiplier);
    }
    return base;
  }, [targetPlanObj, billingCycle, annualDiscount]);

  // Capacity violation check for downgrades
  const downgradeViolations = useMemo(() => {
    if (!targetPlanObj) return [];
    const violations: string[] = [];
    if (targetPlanObj.properties < 999 && usage.properties.used > targetPlanObj.properties) {
      violations.push(`${usage.properties.used} properties (limit: ${targetPlanObj.properties})`);
    }
    if (targetPlanObj.units < 9999 && usage.units.used > targetPlanObj.units) {
      violations.push(`${usage.units.used} units (limit: ${targetPlanObj.units})`);
    }
    if (targetPlanObj.tenants < 9999 && usage.tenants.used > targetPlanObj.tenants) {
      violations.push(`${usage.tenants.used} tenants (limit: ${targetPlanObj.tenants})`);
    }
    if (usage.managers.used > (targetPlanObj.managers ?? 0)) {
      violations.push(`${usage.managers.used} managers (limit: ${targetPlanObj.managers ?? 0})`);
    }
    if (usage.staff.used > (targetPlanObj.staff ?? 0)) {
      violations.push(`${usage.staff.used} staff (limit: ${targetPlanObj.staff ?? 0})`);
    }
    return violations;
  }, [targetPlanObj, usage]);

  const isSamePlanAndCycle = useMemo(() => {
    return Boolean(
      hasActivePaidSubscription &&
      currentPlan &&
      targetPlanObj &&
      targetPlanObj.name.toLowerCase() === currentPlan.name.toLowerCase() &&
      billingCycle === (ownerSettings?.billingCycle || 'monthly')
    );
  }, [hasActivePaidSubscription, currentPlan, targetPlanObj, billingCycle, ownerSettings?.billingCycle]);

  const handleToggleAutoRenew = async () => {
    if (!ownerId) return;
    const currentCancels = Boolean(ownerSettings?.cancelsAtPeriodEnd);
    if (!currentCancels) {
      await cancelOwnerAutopay(ownerId);
      Alert.alert(
        'Autopay Disabled',
        'Auto-renewal cancelled. Account remains active until the end of your billing cycle.'
      );
    } else {
      const activeGw = (ownerSettings?.subscriptionMandate?.activeGateway || 'stripe') as any;
      await updateOwnerAutopay(ownerId, {
        autoRenew: true,
        status: 'active',
        activeGateway: activeGw,
        currentPlanId: currentPlan?.id || 'starter',
        previousActivePlanId: ownerSettings?.previousActivePlanId || currentPlan?.id || 'starter',
        billingCycle: ownerSettings?.billingCycle || 'monthly',
        currentPeriodStart: new Date().toISOString(),
        currentPeriodEnd: ownerSettings?.subscriptionEndsAt || new Date(Date.now() + 30 * 86400000).toISOString(),
        displayDetails: `${activeGw.toUpperCase()} Active Billing`,
        failureCount: 0,
        updatedAt: new Date().toISOString(),
      });
      Alert.alert('Auto-Renewal Updated', 'Subscription auto-renewal reactivated.');
    }
  };

  const handleExecuteCheckout = async () => {
    if (!targetPlanObj || !ownerId) return;

    if (isSamePlanAndCycle) {
      Alert.alert(
        'Already Subscribed',
        `You already have an active subscription to the ${targetPlanObj.name} plan on ${billingCycle === 'annual' ? 'an annual' : 'a monthly'} billing cycle.${ownerSettings?.subscriptionEndsAt ? ` Active until ${new Date(ownerSettings.subscriptionEndsAt).toLocaleDateString()}.` : ''
        }`
      );
      return;
    }

    if (downgradeViolations.length > 0) {
      Alert.alert(
        'Cannot Switch Tier',
        `Your account currently exceeds the limits of this tier: ${downgradeViolations.join(', ')}. Please delete or archive excess items first.`
      );
      return;
    }

    if (Platform.OS === 'ios') {
      Alert.alert(
        'Enterprise Plan Management',
        'Subscription plans cannot be changed in the iOS app. Your plan is managed at the organization account level.',
        [{ text: 'OK', onPress: () => setIsChangeModalOpen(false) }]
      );
      return;
    }

    setIsProcessing(true);

    const now = new Date();
    const invoiceId = `INV-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${String(Math.floor(1000 + Math.random() * 9000))}`;

    const finalizeSubscription = async (transactionRef: string, paymentMethodName: string) => {
      try {
        const isAnnual = billingCycle === 'annual';
        const periodDurationDays = isAnnual ? 365 : 30;
        const expiry = new Date(Date.now() + periodDurationDays * 24 * 60 * 60 * 1000).toISOString();
        const subId = transactionRef || `SUB-${selectedGateway.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;

        const newInvoice: MobilePlatformInvoice = {
          id: invoiceId,
          ownerId,
          ownerName: user?.displayName || 'Property Owner',
          ownerEmail: user?.email || '',
          planId: targetPlanObj.id,
          planName: targetPlanObj.name,
          amount: effectivePrice,
          tax: 0,
          total: effectivePrice,
          currency: 'USD',
          status: 'paid',
          issueDate: now.toISOString(),
          dueDate: now.toISOString(),
          paidAt: now.toISOString(),
          periodStart: now.toISOString(),
          periodEnd: expiry,
          billingCycle,
          paymentMethod: paymentMethodName,
          transactionRef: subId,
          notes: `Official platform invoice for ${targetPlanObj.name} plan (${isAnnual ? 'Annual' : 'Monthly'})`,
        };

        // 1. Save Platform Invoice
        await savePlatformInvoice(newInvoice);

        // 2. Update Owner Settings
        const mandate = {
          activeGateway: selectedGateway as any,
          mandateId: subId,
          customerId: ownerId,
          status: 'active' as const,
          autoRenew: true,
          nextBillingDate: expiry,
          billingCycle,
          currentPlanId: targetPlanObj.id,
          planId: targetPlanObj.id,
          planName: targetPlanObj.name,
          amount: effectivePrice,
          currency: 'USD',
          failureCount: 0,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        };

        await saveOwnerSettings(ownerId, {
          planId: targetPlanObj.id,
          planName: targetPlanObj.name,
          planStatus: 'active',
          subscriptionEndsAt: expiry,
          trialEndsAt: null,
          billingCycle,
          autoRenew: true,
          cancelsAtPeriodEnd: false,
          previousActivePlanId: targetPlanObj.id,
          isInitialTrial: false,
          purgeScheduledAt: null,
          subscriptionMandate: mandate,
        });

        // 3. Update User Profile
        if (updateUserProfile) {
          await updateUserProfile({
            plan: targetPlanObj.name as any,
            status: 'active',
          });
        }

        if (isFirebaseConfigured) {
          await setDoc(
            doc(db, 'owners', ownerId),
            {
              planId: targetPlanObj.id,
              planName: targetPlanObj.name,
              planStatus: 'active',
              subscriptionEndsAt: expiry,
              trialEndsAt: null,
              billingCycle,
              autoRenew: true,
              cancelsAtPeriodEnd: false,
              previousActivePlanId: targetPlanObj.id,
              isInitialTrial: false,
              purgeScheduledAt: null,
              subscriptionMandate: mandate,
            },
            { merge: true }
          ).catch(console.warn);

          await setDoc(
            doc(db, 'users', ownerId),
            { plan: targetPlanObj.name, status: 'active' },
            { merge: true }
          ).catch(console.warn);
        }

        setIsProcessing(false);
        setIsChangeModalOpen(false);

        if (effectivePrice > 0 && user?.email) {
          dispatchSubscriptionReceiptEmail({
            invoice: newInvoice,
            ownerEmail: user.email,
            ownerName: user.displayName || 'Property Owner',
            ownerId,
            planName: targetPlanObj.name,
            billingCycle,
            amount: effectivePrice,
            transactionId: subId,
            paymentMethod: paymentMethodName,
            currencySymbol: '$',
          }).catch((emailErr) => {
            console.warn('[OwnerPlanSubscriptionScreen] Subscription receipt email dispatch:', emailErr);
          });
        }

        Alert.alert(
          'Subscription Activated! 🎉',
          `Successfully subscribed to ${targetPlanObj.name} plan via ${paymentMethodName}.\n\nYour operational workspace is now fully unlocked!`,
          [
            {
              text: 'Go to Dashboard',
              onPress: () => {
                if (onNavigate) onNavigate('owner_dashboard');
              },
            },
          ]
        );
      } catch (err: any) {
        setIsProcessing(false);
        Alert.alert('Activation Error', err?.message || 'Failed to complete subscription activation.');
      }
    };

    // 1. Stripe Checkout (Real Gateway)
    if (selectedGateway === 'stripe') {
      const stripePub = state.platformGateways?.stripe?.pubKey || '';
      if (!stripePub || stripePub === 'pk_test_sample') {
        setIsProcessing(false);
        Alert.alert(
          'Stripe Key Missing',
          'Please configure your live Stripe Publishable Key in Platform Gateway Settings to accept real card subscriptions.'
        );
        return;
      }
      await launchStripePayment({
        publishableKey: stripePub,
        amount: effectivePrice,
        currency: 'USD',
        paymentRecordId: invoiceId,
        customerName: user?.displayName || 'Property Owner',
        customerEmail: user?.email || '',
        ownerId,
        role: 'owner',
        onSuccess: (res) => {
          finalizeSubscription(res.paymentIntentId, 'Stripe Card');
        },
        onError: (err) => {
          setIsProcessing(false);
          Alert.alert('Stripe Notice', err);
        },
      });
      return;
    }

    // 3. Razorpay Checkout (Real Gateway)
    if (selectedGateway === 'razorpay') {
      const rzpKey = state.platformGateways?.razorpay?.keyId || '';
      if (!rzpKey || rzpKey === 'rzp_test_sample') {
        setIsProcessing(false);
        Alert.alert(
          'Razorpay Key Missing',
          'Please configure your live Razorpay Key ID in Platform Gateway Settings to accept real UPI/card subscriptions.'
        );
        return;
      }
      const inrAmount = Math.round(convert(effectivePrice, 'USD', 'INR'));
      await launchRazorpayPayment({
        keyId: rzpKey,
        amount: inrAmount,
        currency: 'INR',
        name: `Propithub ${targetPlanObj.name}`,
        description: `Subscription fee for ${targetPlanObj.name} plan`,
        paymentRecordId: invoiceId,
        customerName: user?.displayName || 'Property Owner',
        customerEmail: user?.email || '',
        customerPhone: user?.phone || '',
        ownerId,
        role: 'owner',
        onSuccess: (res) => {
          finalizeSubscription(res.paymentId, 'Razorpay');
        },
        onError: (err) => {
          setIsProcessing(false);
          Alert.alert('Razorpay Notice', err);
        },
      });
      return;
    }

    // 4. Easebuzz Live Production Gateway (Real Gateway)
    if (selectedGateway === 'easebuzz') {
      const ebKey = state.platformGateways?.easebuzz?.merchantKey || '';
      const ebSalt = state.platformGateways?.easebuzz?.salt || '';
      if (!ebKey || ebKey === 'LIVE_EBZ_PROD') {
        setIsProcessing(false);
        Alert.alert(
          'Easebuzz Key Missing',
          'Please configure your Easebuzz Merchant Key in Platform Gateway Settings.'
        );
        return;
      }
      const inrAmount = Math.round(convert(effectivePrice, 'USD', 'INR'));
      await launchEasebuzzPayment({
        merchantKey: ebKey,
        salt: ebSalt,
        amount: inrAmount,
        currency: 'INR',
        name: `Propithub ${targetPlanObj.name}`,
        description: `Subscription fee for ${targetPlanObj.name} plan`,
        paymentRecordId: invoiceId,
        customerName: user?.displayName || 'Property Owner',
        customerEmail: user?.email || '',
        customerPhone: user?.phone || '',
        ownerId,
        onSuccess: (res) => {
          finalizeSubscription(res.paymentId || res.txnid, 'Easebuzz');
        },
        onError: (err) => {
          setIsProcessing(false);
          Alert.alert('Easebuzz Notice', err);
        },
      });
      return;
    }

    // 5. PayPal Checkout (Real Gateway)
    if (selectedGateway === 'paypal') {
      const ppClientId = state.platformGateways?.paypal?.clientId || '';
      if (!ppClientId || ppClientId === 'paypal_test_sample') {
        setIsProcessing(false);
        Alert.alert(
          'PayPal Key Missing',
          'Please configure your live PayPal Client ID in Platform Gateway Settings.'
        );
        return;
      }
      await launchPayPalPayment({
        clientId: ppClientId,
        amount: effectivePrice,
        currency: 'USD',
        name: `Propithub ${targetPlanObj.name}`,
        description: `Subscription fee for ${targetPlanObj.name} plan`,
        paymentRecordId: invoiceId,
        customerEmail: user?.email || '',
        ownerId,
        role: 'owner',
        onSuccess: (res) => {
          finalizeSubscription(res.paymentId, 'PayPal');
        },
        onError: (err) => {
          setIsProcessing(false);
          Alert.alert('PayPal Notice', err);
        },
      });
      return;
    }

    setIsProcessing(false);
  };

  const handleConfirmBoostPurchase = async () => {
    if (!buyingBoostPlan) return;
    if (isBoostPassActive) {
      Alert.alert(
        'Pass Active',
        `You already have an active Spotlight Pass running (${boostPassDaysRemaining}d remaining). You cannot purchase another pass until it expires.`
      );
      return;
    }

    if (Platform.OS === 'ios') {
      Alert.alert(
        'Enterprise Plan Management',
        'Add-ons cannot be purchased in the iOS app. They are managed at the organization account level.',
        [{ text: 'OK', onPress: () => setBuyingBoostPlan(null) }]
      );
      return;
    }

    setIsProcessingBoost(true);
    const boostPlan = buyingBoostPlan;
    const planPrice = Number(boostPlan.price) || 0;
    const boostTxnId = `BOOST-${Math.floor(100000 + Math.random() * 900000)}`;

    const applyBoostActivation = async () => {
      const nowIso = new Date().toISOString();
      const expiryIso = new Date(Date.now() + boostPlan.days * 86400000).toISOString();

      const updatedBoostSettings = {
        popularBoostUntil: expiryIso,
        popularBoostPlanId: boostPlan.id,
        popularBoostPlanName: boostPlan.name,
        popularBoostPlanPrice: planPrice,
        popularBoostDays: boostPlan.days,
        popularBoostActivatedAt: nowIso,
      };

      const invoiceId = `INV-BOOST-${Math.floor(100000 + Math.random() * 900000)}`;
      const newInvoice: MobilePlatformInvoice = {
        id: invoiceId,
        ownerId: ownerId || '',
        ownerName: user?.displayName || 'Property Owner',
        ownerEmail: user?.email || 'owner@propithub.com',
        planId: boostPlan.id,
        planName: `Spotlight Pass: ${boostPlan.name} (${boostPlan.days} Days · All Available Listings)`,
        periodStart: nowIso,
        periodEnd: expiryIso,
        amount: planPrice,
        tax: 0,
        total: planPrice,
        billingCycle: 'monthly',
        currency: 'USD',
        status: 'paid',
        issueDate: nowIso,
        dueDate: nowIso,
        paidAt: nowIso,
        paymentMethod: boostGateway.toUpperCase(),
        transactionRef: boostTxnId,
        notes: `Popular Listing Spotlight Pass (${boostPlan.days} Days) featuring all vacant/available listings`,
      };

      try {
        if (ownerId) {
          await saveOwnerSettings(ownerId, updatedBoostSettings);
        }
        await savePlatformInvoice(newInvoice);

        // Update all vacant/public units of this owner
        const targetUnits = (state.units || []).filter(
          (u) => (u.ownerId === ownerId || !u.ownerId) && (u.status === 'vacant' || (u as any).isListedPublicly)
        );
        for (const u of targetUnits) {
          saveUnit({
            ...u,
            isPopular: true,
            isListedPublicly: true,
            popularUntil: expiryIso,
            popularActivatedAt: nowIso,
            popularPlanId: boostPlan.id,
            popularPlanPrice: boostPlan.price,
          });
        }

        if (user?.email) {
          dispatchSubscriptionReceiptEmail({
            invoice: newInvoice,
            ownerEmail: user.email,
            ownerName: user.displayName || 'Property Owner',
            ownerId: ownerId || '',
            planName: `Spotlight Pass: ${boostPlan.name} (${boostPlan.days} Days)`,
            billingCycle: 'monthly',
            amount: planPrice,
            transactionId: boostTxnId,
            paymentMethod: boostGateway.toUpperCase(),
            currencySymbol: '$',
          }).catch((emailErr) => {
            console.warn('[OwnerPlanSubscriptionScreen] Boost receipt email dispatch:', emailErr);
          });
        }

        Alert.alert(
          'Spotlight Pass Activated! 🔥',
          `"${boostPlan.name}" is now active! All your available listings are featured at the top of search for ${boostPlan.days} days.`
        );
      } catch (err: any) {
        Alert.alert('Notice', `Pass activated locally. ${err?.message || ''}`);
      } finally {
        setIsProcessingBoost(false);
        setBuyingBoostPlan(null);
      }
    };

    try {
      if (boostGateway === 'easebuzz') {
        const ebKey = state.platformGateways?.easebuzz?.merchantKey?.trim() || '';
        const ebSalt = state.platformGateways?.easebuzz?.salt?.trim() || '';
        if (!ebKey || !ebSalt || ebKey === 'LIVE_EBZ_PROD') {
          setIsProcessingBoost(false);
          Alert.alert(
            'Gateway Configuration Required',
            'Easebuzz Merchant Key and Salt must be configured in Platform Gateway Settings before purchasing a Spotlight Pass.'
          );
          return;
        }
        await launchEasebuzzPayment({
          merchantKey: ebKey,
          salt: ebSalt,
          amount: Math.round(convert(planPrice, 'USD', 'INR')),
          currency: 'INR',
          name: `Spotlight Pass: ${boostPlan.name}`,
          description: `${boostPlan.days}-Day Popular Spotlight`,
          paymentRecordId: boostTxnId,
          customerName: user?.displayName || 'Owner',
          customerEmail: user?.email || '',
          ownerId: ownerId || '',
          onSuccess: () => applyBoostActivation(),
          onError: (err) => {
            setIsProcessingBoost(false);
            Alert.alert('Payment Notice', String(err));
          },
        });
        return;
      }

      if (boostGateway === 'razorpay') {
        const rzpKey = state.platformGateways?.razorpay?.keyId?.trim() || '';
        if (!rzpKey || rzpKey === 'rzp_test_sample') {
          setIsProcessingBoost(false);
          Alert.alert(
            'Gateway Configuration Required',
            'Razorpay Key ID must be configured in Platform Gateway Settings before purchasing a Spotlight Pass.'
          );
          return;
        }
        await launchRazorpayPayment({
          keyId: rzpKey,
          amount: Math.round(convert(planPrice, 'USD', 'INR')),
          currency: 'INR',
          name: `Spotlight Pass: ${boostPlan.name}`,
          description: `${boostPlan.days}-Day Popular Spotlight`,
          paymentRecordId: boostTxnId,
          customerName: user?.displayName || 'Owner',
          customerEmail: user?.email || '',
          customerPhone: user?.phone || '',
          role: 'owner',
          ownerId: ownerId || '',
          planId: boostPlan.id,
          billingCycle: 'monthly',
          onSuccess: () => applyBoostActivation(),
          onError: (err) => {
            setIsProcessingBoost(false);
            Alert.alert('Payment Notice', String(err));
          },
        });
        return;
      }

      if (boostGateway === 'stripe') {
        const stripePub = state.platformGateways?.stripe?.pubKey?.trim() || '';
        if (!stripePub || stripePub === 'pk_test_sample') {
          setIsProcessingBoost(false);
          Alert.alert(
            'Gateway Configuration Required',
            'Stripe Publishable Key must be configured in Platform Gateway Settings before purchasing a Spotlight Pass.'
          );
          return;
        }
        await launchStripePayment({
          publishableKey: stripePub,
          amount: planPrice,
          currency: 'usd',
          paymentRecordId: boostTxnId,
          customerName: user?.displayName || 'Owner',
          customerEmail: user?.email || '',
          role: 'owner',
          ownerId: ownerId || '',
          onSuccess: () => applyBoostActivation(),
          onError: (err) => {
            setIsProcessingBoost(false);
            Alert.alert('Payment Notice', String(err));
          },
        });
        return;
      }

      if (boostGateway === 'paypal') {
        const paypalClientId = state.platformGateways?.paypal?.clientId?.trim() || '';
        if (!paypalClientId || paypalClientId === 'paypal_test_sample') {
          setIsProcessingBoost(false);
          Alert.alert(
            'Gateway Configuration Required',
            'PayPal Client ID must be configured in Platform Gateway Settings before purchasing a Spotlight Pass.'
          );
          return;
        }
        await launchPayPalPayment({
          clientId: paypalClientId,
          amount: planPrice,
          currency: 'USD',
          name: `Spotlight Pass: ${boostPlan.name}`,
          description: `${boostPlan.days}-Day Popular Spotlight`,
          paymentRecordId: boostTxnId,
          customerEmail: user?.email || '',
          ownerId: ownerId || '',
          role: 'owner',
          onSuccess: () => applyBoostActivation(),
          onError: (err) => {
            setIsProcessingBoost(false);
            Alert.alert('Payment Notice', String(err));
          },
        });
        return;
      }

      setIsProcessingBoost(false);
      Alert.alert(
        'Gateway Configuration Required',
        'Please select a configured payment gateway before purchasing a Spotlight Pass.'
      );
    } catch (err: any) {
      setIsProcessingBoost(false);
      Alert.alert('Payment Error', err?.message || 'Transaction could not be processed.');
    }
  };

  const isGatewayConfigured = useCallback(
    (gwKey: 'stripe' | 'razorpay' | 'paypal' | 'easebuzz'): boolean => {
      const g = state.platformGateways;
      if (gwKey === 'stripe') {
        const k = g?.stripe?.pubKey?.trim() || '';
        return Boolean(k && k !== 'pk_test_sample');
      }
      if (gwKey === 'razorpay') {
        const k = g?.razorpay?.keyId?.trim() || '';
        return Boolean(k && k !== 'rzp_test_sample');
      }
      if (gwKey === 'easebuzz') {
        const k = g?.easebuzz?.merchantKey?.trim() || '';
        const s = g?.easebuzz?.salt?.trim() || '';
        return Boolean(k && s && k !== 'LIVE_EBZ_PROD');
      }
      if (gwKey === 'paypal') {
        const k = g?.paypal?.clientId?.trim() || '';
        return Boolean(k && k !== 'paypal_test_sample');
      }
      return false;
    },
    [state.platformGateways]
  );

  const handleAuthorizeLiveGatewayMandate = async () => {
    if (!ownerId) return;
    if (Platform.OS === 'ios') {
      Alert.alert(
        'Enterprise Plan Management',
        'Billing methods cannot be changed in the iOS app. They are managed at the organization account level.',
        [{ text: 'OK', onPress: () => setIsChangePaymentMethodOpen(false) }]
      );
      return;
    }
    if (!mandateConsentChecked) {
      Alert.alert('Consent Required', 'Please check the mandate authorization checkbox to proceed.');
      return;
    }
    if (!isGatewayConfigured(selectedNewGateway)) {
      Alert.alert(
        'Gateway Configuration Required',
        `Live credentials for ${selectedNewGateway.toUpperCase()} are not configured in Platform Gateway Settings. Please configure live keys first.`
      );
      return;
    }

    const g = state.platformGateways;
    const mandateTxnId = `MANDATE-${selectedNewGateway.toUpperCase()}-${Date.now()}`;
    setIsProcessing(true);

    const finalizeMandate = async (mandateToken: string, displayDetails: string) => {
      try {
        await updateOwnerAutopay(ownerId, {
          activeGateway: selectedNewGateway,
          mandateId: mandateToken,
          status: 'active',
          autoRenew: true,
          displayDetails,
          updatedAt: new Date().toISOString(),
        });
        Alert.alert(
          'Payment Method Verified ✓',
          `Active billing method switched to ${displayDetails}. Previous mandate cancelled.`
        );
        setIsChangePaymentMethodOpen(false);
      } catch (err: any) {
        Alert.alert('Error', err?.message || 'Failed to update billing method.');
      } finally {
        setIsProcessing(false);
      }
    };

    if (selectedNewGateway === 'stripe') {
      await launchStripePayment({
        publishableKey: g?.stripe?.pubKey?.trim() || '',
        amount: 1,
        currency: 'USD',
        paymentRecordId: mandateTxnId,
        customerName: user?.displayName || 'Property Owner',
        customerEmail: user?.email || '',
        ownerId,
        role: 'owner',
        onSuccess: (res) => finalizeMandate(res.paymentIntentId, 'Stripe Verified Card'),
        onError: (err) => {
          setIsProcessing(false);
          Alert.alert('Stripe Authorization Notice', err);
        },
      });
      return;
    }

    if (selectedNewGateway === 'razorpay') {
      const upiDisplay = mandateRzpSubMode === 'upi' && mandateUpiId.trim()
        ? `Razorpay UPI (${mandateUpiId.trim()})`
        : 'Razorpay Verified Method';
      await launchRazorpayPayment({
        keyId: g?.razorpay?.keyId?.trim() || '',
        amount: 1,
        currency: 'INR',
        name: 'Propithub Autopay Mandate',
        description: 'Verify recurring subscription payment method',
        paymentRecordId: mandateTxnId,
        customerName: user?.displayName || 'Property Owner',
        customerEmail: user?.email || '',
        customerPhone: user?.phone || '',
        ownerId,
        role: 'owner',
        onSuccess: (res) => finalizeMandate(res.paymentId, upiDisplay),
        onError: (err) => {
          setIsProcessing(false);
          Alert.alert('Razorpay Authorization Notice', err);
        },
      });
      return;
    }

    if (selectedNewGateway === 'easebuzz') {
      const acctSuffix = mandateAccountNum.replace(/\D/g, '').slice(-4);
      const ebDisplay = acctSuffix ? `Easebuzz e-NACH (${mandateBankName} •••• ${acctSuffix})` : 'Easebuzz Verified e-NACH';
      await launchEasebuzzPayment({
        merchantKey: g?.easebuzz?.merchantKey?.trim() || '',
        salt: g?.easebuzz?.salt?.trim() || '',
        amount: 1,
        currency: 'INR',
        name: 'Propithub e-NACH Mandate',
        description: 'Verify recurring subscription payment method',
        paymentRecordId: mandateTxnId,
        customerName: user?.displayName || 'Property Owner',
        customerEmail: user?.email || '',
        customerPhone: user?.phone || '',
        ownerId,
        onSuccess: (res) => finalizeMandate(res.paymentId || res.txnid, ebDisplay),
        onError: (err) => {
          setIsProcessing(false);
          Alert.alert('Easebuzz Authorization Notice', err);
        },
      });
      return;
    }

    if (selectedNewGateway === 'paypal') {
      const ppEmail = (mandatePaypalEmail || user?.email || '').trim();
      await launchPayPalPayment({
        clientId: g?.paypal?.clientId?.trim() || '',
        amount: 1,
        currency: 'USD',
        name: 'Propithub PayPal Mandate',
        description: 'Verify recurring subscription payment method',
        paymentRecordId: mandateTxnId,
        customerEmail: ppEmail,
        ownerId,
        role: 'owner',
        onSuccess: (res) => finalizeMandate(res.paymentId, ppEmail ? `PayPal (${ppEmail})` : 'PayPal Verified Account'),
        onError: (err) => {
          setIsProcessing(false);
          Alert.alert('PayPal Authorization Notice', err);
        },
      });
      return;
    }

    setIsProcessing(false);
  };

  const handleDownloadInvoicePdf = async (inv: MobilePlatformInvoice) => {
    try {
      const html = buildPlatformInvoiceHtml(inv, state.platformInvoiceTemplate);
      if (Platform.OS === 'web') {
        await Print.printAsync({ html });
        return;
      }
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: `Platform Invoice ${inv.id}`,
          UTI: 'com.adobe.pdf',
        });
      } else {
        Alert.alert('PDF Generated', `Invoice saved to: ${uri}`);
      }
    } catch (err: any) {
      Alert.alert('PDF Error', err?.message || 'Unable to generate invoice PDF.');
    }
  };

  const handleShareInvoiceSummary = async (inv: MobilePlatformInvoice) => {
    const settledStr = new Date(inv.paidAt || inv.issueDate).toLocaleDateString();
    const summary =
      `Propithub Platform Receipt\n` +
      `Invoice: ${inv.id}\n` +
      `Plan: ${inv.planName} (${inv.billingCycle || 'monthly'})\n` +
      `Amount: $${inv.total.toFixed(2)} ${inv.currency || 'USD'}\n` +
      `Status: ${inv.status.toUpperCase()}\n` +
      `Method: ${inv.paymentMethod || 'Online Gateway'}\n` +
      `Ref: ${inv.transactionRef || 'N/A'}\n` +
      `Date: ${settledStr}`;
    try {
      await Share.share({ message: summary, title: `Propithub Receipt ${inv.id}` });
    } catch (err: any) {
      Alert.alert('Share Error', err?.message || 'Could not share receipt summary.');
    }
  };

  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);


  const renderTierCard = (plan: (typeof commercialPlans)[number]) => {
              const isCurrent = currentPlan?.name.toLowerCase() === plan.name.toLowerCase();
              const currentPrice = Number(currentPlan?.price) || 0;
              const relation: 'current' | 'upgrade' | 'downgrade' = isCurrent ? 'current' : (Number(plan.price) || 0) > currentPrice ? 'upgrade' : 'downgrade';
              const fitsUsage =
                plan.properties >= usage.properties.used &&
                plan.units >= usage.units.used &&
                plan.tenants >= usage.tenants.used &&
                (plan.managers ?? 0) >= usage.managers.used &&
                (plan.staff ?? 0) >= usage.staff.used;
              return (
                <View
                  key={plan.id}
                  style={[
                    styles.tierCard,
                    { backgroundColor: colors.surface, borderColor: colors.line },
                    isCurrent && {
                      borderColor: '#10B981',
                      backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#F0FDF4',
                    },
                  ]}
                >
                  <View style={styles.tierHeader}>
                    <View>
                      <Text style={[styles.tierName, { color: isCurrent && !isDark ? '#0F172A' : colors.navy }]}>{plan.name}</Text>
                      <Text style={styles.tierPricing}>
                        ${plan.price}
                        <Text style={[styles.tierPeriod, { color: isCurrent && !isDark ? '#475569' : colors.inkSoft }]}> / month</Text>
                      </Text>
                      {!isCurrent && (
                        <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                          <View style={[styles.tierChip, { backgroundColor: relation === 'upgrade' ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.15)' }]}>
                            <Text style={[styles.tierChipText, { color: relation === 'upgrade' ? '#059669' : '#B45309' }]}>{relation === 'upgrade' ? '↑ UPGRADE' : '↓ DOWNGRADE'}</Text>
                          </View>
                          <View style={[styles.tierChip, { backgroundColor: fitsUsage ? 'rgba(59,130,246,0.14)' : 'rgba(239,68,68,0.14)' }]}>
                            <Text style={[styles.tierChipText, { color: fitsUsage ? '#2563EB' : '#DC2626' }]}>{fitsUsage ? 'FITS YOUR USAGE' : 'BELOW YOUR USAGE'}</Text>
                          </View>
                        </View>
                      )}
                    </View>
                    {isCurrent ? (
                      <View style={[styles.currentTierPill, isDark && { backgroundColor: 'rgba(16, 185, 129, 0.25)', borderColor: 'rgba(16, 185, 129, 0.4)' }]}>
                        <Text style={[styles.currentTierPillText, isDark && { color: '#34D399' }]}>Current Plan</Text>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={styles.tierSelectBtn}
                        onPress={() => {
                          setSelectedPlanName(plan.name);
                          setIsChangeModalOpen(true);
                        }}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.tierSelectBtnText}>{relation === 'upgrade' ? 'Upgrade' : 'Downgrade'}</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <View style={[styles.tierLimitsGrid, { borderTopColor: isCurrent && !isDark ? '#BBF7D0' : colors.line }]}>
                    <View style={styles.tierLimitsRow}>
                      <View style={styles.tierLimitItem}>
                        <Text style={[styles.tierLimitValue, { color: isCurrent && !isDark ? '#0F172A' : colors.navy }]} numberOfLines={1}>
                          {plan.properties >= 999 ? 'Unlimited' : plan.properties}
                        </Text>
                        <Text style={[styles.tierLimitLabel, { color: isCurrent && !isDark ? '#475569' : colors.inkSoft }]} numberOfLines={1}>Properties</Text>
                      </View>
                      <View style={styles.tierLimitItem}>
                        <Text style={[styles.tierLimitValue, { color: isCurrent && !isDark ? '#0F172A' : colors.navy }]} numberOfLines={1}>
                          {plan.units >= 9999 ? 'Unlimited' : plan.units}
                        </Text>
                        <Text style={[styles.tierLimitLabel, { color: isCurrent && !isDark ? '#475569' : colors.inkSoft }]} numberOfLines={1}>Units</Text>
                      </View>
                      <View style={styles.tierLimitItem}>
                        <Text style={[styles.tierLimitValue, { color: isCurrent && !isDark ? '#0F172A' : colors.navy }]} numberOfLines={1}>
                          {plan.tenants >= 9999 ? 'Unlimited' : plan.tenants}
                        </Text>
                        <Text style={[styles.tierLimitLabel, { color: isCurrent && !isDark ? '#475569' : colors.inkSoft }]} numberOfLines={1}>Tenants</Text>
                      </View>
                    </View>

                    <View style={[styles.tierLimitsRow, { marginTop: 10 }]}>
                      <View style={styles.tierLimitItem}>
                        <Text style={[styles.tierLimitValue, { color: isCurrent && !isDark ? '#0F172A' : colors.navy }]} numberOfLines={1}>{plan.managers ?? 0}</Text>
                        <Text style={[styles.tierLimitLabel, { color: isCurrent && !isDark ? '#475569' : colors.inkSoft }]} numberOfLines={1}>Managers</Text>
                      </View>
                      <View style={styles.tierLimitItem}>
                        <Text style={[styles.tierLimitValue, { color: isCurrent && !isDark ? '#0F172A' : colors.navy }]} numberOfLines={1}>{plan.staff ?? 0}</Text>
                        <Text style={[styles.tierLimitLabel, { color: isCurrent && !isDark ? '#475569' : colors.inkSoft }]} numberOfLines={1}>Tech Staff</Text>
                      </View>
                    </View>
                  </View>
                </View>
              );
  };

  return (
    <ScreenContainer
      scrollable
      refreshing={refreshing}
      onRefresh={handleRefresh}
      backgroundColor={colors.surface}
      contentContainerStyle={[styles.content, { backgroundColor: colors.background }]}
      header={
        <>
          <ScreenStatusBar />
          <Header
            title="Subscription"
            onNotificationPress={() => onNavigate?.('notifications_center')}
            onProfilePress={onProfilePress}
          />
        </>
      }
    >
        {/* 15-Day Dropout Permanent Deletion Warning Banner */}
        {isInitialTrialDropout && (
          <View
            style={{
              backgroundColor: '#FEF2F2',
              borderWidth: 1.5,
              borderColor: '#EF4444',
              borderRadius: 12,
              padding: 14,
              marginBottom: 14,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <Feather name="alert-triangle" size={16} color="#DC2626" />
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#991B1B' }}>
                Account Deletion Warning: {purgeDaysLeft !== null ? `${purgeDaysLeft}d Remaining` : 'Pending'}
              </Text>
            </View>
            <Text style={{ fontSize: 11.5, color: '#7F1D1D', lineHeight: 16 }}>
              Your trial expired without an active plan. Unconverted accounts and property photos will be wiped permanently on{' '}
              {purgeScheduledAt ? new Date(purgeScheduledAt).toLocaleDateString() : 'Day 15'}. Choose a plan below to retain your data.
            </Text>
          </View>
        )}

        {/* Support Dark Hero Card - Exact match of Helpdesk screen */}
        <View style={[styles.supportDarkCard, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={styles.heroTopRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.heroEyebrow}>CURRENT SUBSCRIPTION</Text>
              <Text style={[styles.bannerHeading, { color: colors.navy }]} numberOfLines={1}>
                {isTrial ? 'Free Trial' : `${currentPlanName} Plan`}
              </Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                hasActivePaidSubscription
                  ? styles.statusBadgeActive
                  : isTrial
                    ? styles.statusBadgeTrial
                    : styles.statusBadgeExpired,
              ]}
            >
              <Text
                style={[
                  styles.statusBadgeText,
                  hasActivePaidSubscription
                    ? styles.statusBadgeTextActive
                    : isTrial
                      ? styles.statusBadgeTextTrial
                      : styles.statusBadgeTextExpired,
                ]}
                numberOfLines={1}
              >
                {hasActivePaidSubscription
                  ? 'ACTIVE PLAN'
                  : isTrial
                    ? `TRIAL (${daysLeft}d left)`
                    : 'EXPIRED'}
              </Text>
            </View>
          </View>

          <Text style={[styles.bannerSub, { color: colors.inkSoft }]}>
            {hasActivePaidSubscription
              ? `Your workspace is active. Renews on ${new Date(
                ownerSettings?.subscriptionEndsAt || Date.now() + 30 * 86400000
              ).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}.`
              : isTrial
                ? 'You are trialing the Starter tier. Upgrade to Growth or Enterprise to add Managers and expand capacity.'
                : 'Your subscription has ended. Upgrade to an active plan below to restore full operational access.'}
          </Text>

          <View style={styles.heroBtnRow}>
            <TouchableOpacity
              style={styles.raiseTicketBtn}
              onPress={() => {
                setSelectedPlanName(currentPlan?.name || 'Growth');
                setIsChangeModalOpen(true);
              }}
              activeOpacity={0.85}
            >
              <Feather name="arrow-up-circle" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.raiseTicketBtnText}>Change Plan</Text>
            </TouchableOpacity>

            {!isTrial && hasActivePaidSubscription && (
              <TouchableOpacity
                style={styles.cancelRenewBtn}
                onPress={handleToggleAutoRenew}
                activeOpacity={0.85}
              >
                <Text style={styles.cancelRenewBtnText}>
                  {ownerSettings?.cancelsAtPeriodEnd ? 'Reactivate' : 'Cancel Renewal'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Subscription Autopay & Mandate Card */}
        {(() => {
          const activeMandate = ownerSettings?.subscriptionMandate;
          const hasMandate = Boolean(activeMandate?.mandateId || (activeMandate?.status === 'active' && activeMandate?.activeGateway));
          const isAutopayActive = Boolean(
            hasMandate &&
            ownerSettings?.autoRenew === true &&
            !ownerSettings?.cancelsAtPeriodEnd
          );
          const currentGatewayKey = activeMandate?.activeGateway;
          const gwInfo = currentGatewayKey ? availableGateways.find((g) => g.key === currentGatewayKey) : null;

          const commercialPlans = state.plans
            .filter((p) => !p.isArchived && !p.isTrialOnly && p.id !== 'free_trial')
            .sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));

          const baseCommercialPlan = commercialPlans.find(
            (p) =>
              (ownerSettings?.planId && p.id.toLowerCase() === ownerSettings.planId.toLowerCase() && p.id !== 'free_trial') ||
              (ownerSettings?.planName && p.name.toLowerCase() === ownerSettings.planName.toLowerCase() && !p.name.toLowerCase().includes('trial'))
          ) || commercialPlans[0] || { name: 'Starter', price: 29 };

          return (
            <View
              style={{
                backgroundColor: colors.surface,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.line,
                marginBottom: 14,
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: 14,
                  backgroundColor: colors.surfaceSunken,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.line,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Feather name="repeat" size={16} color={colors.brass} />
                  <View>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.navy }}>Subscription Autopay</Text>
                  </View>
                </View>
                <View
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 999,
                    backgroundColor: isAutopayActive ? '#DCFCE7' : '#FEF3C7',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: isAutopayActive ? '#166534' : '#92400E',
                    }}
                  >
                    {isAutopayActive ? 'Active' : 'Disabled'}
                  </Text>
                </View>
              </View>

              <View style={{ padding: 14 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
                  <View style={{ flex: 1, marginRight: 8, backgroundColor: colors.surfaceSunken, padding: 10, borderRadius: 8 }}>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: colors.inkSoft, textTransform: 'uppercase' }}>
                      Active Gateway
                    </Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.navy, marginTop: 2 }}>
                      {hasMandate && gwInfo ? gwInfo.shortTitle : 'None'}
                    </Text>
                    <Text style={{ fontSize: 10, color: colors.inkSoft, marginTop: 1 }}>
                      {hasMandate && activeMandate?.mandateId ? `Ref: ${activeMandate.mandateId.slice(-8)}` : 'No mandate'}
                    </Text>
                  </View>

                  <View style={{ flex: 1, backgroundColor: colors.surfaceSunken, padding: 10, borderRadius: 8 }}>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: colors.inkSoft, textTransform: 'uppercase' }}>
                      {isTrial ? 'Trial Transition Terms' : 'Next Renewal'}
                    </Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.navy, marginTop: 2 }}>
                      {isTrial ? `Base Plan (${baseCommercialPlan.name} @ $${baseCommercialPlan.price}/mo)` : `${currentPlan?.name || 'Growth'}`}
                    </Text>
                    <Text style={{ fontSize: 10, color: colors.inkSoft, marginTop: 1 }}>
                      {ownerSettings?.subscriptionEndsAt
                        ? new Date(ownerSettings.subscriptionEndsAt).toLocaleDateString()
                        : isTrial
                          ? `${daysLeft} days remaining (Manual renewal)`
                          : 'On period end'}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    style={{
                      flex: 1,
                      backgroundColor: colors.surfaceSunken,
                      borderWidth: 1,
                      borderColor: colors.line,
                      paddingVertical: 9,
                      borderRadius: 8,
                      alignItems: 'center',
                    }}
                    onPress={() => {
                      setSelectedNewGateway((activeMandate?.activeGateway || 'stripe') as any);
                      setIsChangePaymentMethodOpen(true);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.navy }}>
                      {hasMandate ? 'Change Method' : 'Add Method'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={{
                      flex: 1,
                      backgroundColor: isAutopayActive ? '#FEE2E2' : colors.brass,
                      paddingVertical: 9,
                      borderRadius: 8,
                      alignItems: 'center',
                    }}
                    onPress={() => {
                      if (!hasMandate) {
                        setSelectedNewGateway('stripe');
                        setIsChangePaymentMethodOpen(true);
                      } else {
                        handleToggleAutoRenew();
                      }
                    }}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: isAutopayActive ? '#991B1B' : '#FFFFFF',
                      }}
                    >
                      {isAutopayActive ? 'Pause Autopay' : 'Enable Autopay'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          );
        })()}

        {/* Status Filter / Segmented Tabs - Exact match of Helpdesk screen */}
        <View style={[styles.tabContainer, { backgroundColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'plans' && [styles.tabButtonActive, { backgroundColor: colors.surface, borderColor: colors.line }]]}
            onPress={() => setActiveTab('plans')}
            activeOpacity={0.8}
          >
            <Text style={[styles.tabText, activeTab === 'plans' && [styles.tabTextActive, { color: colors.navy }]]}>
              Plans
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'invoices' && [styles.tabButtonActive, { backgroundColor: colors.surface, borderColor: colors.line }]]}
            onPress={() => setActiveTab('invoices')}
            activeOpacity={0.8}
          >
            <Text style={[styles.tabText, activeTab === 'invoices' && [styles.tabTextActive, { color: colors.navy }]]}>
              Receipts ({myInvoices.length})
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'plans' ? (
          <>
            {/* 1 · Your current plan */}
            <Text style={[styles.sectionHeading, { color: colors.inkSoft }]}>1 · YOUR CURRENT PLAN</Text>
            {currentTier ? (
              renderTierCard(currentTier)
            ) : (
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                <Text style={[styles.cardTitle, { color: colors.navy }]}>{isTrial ? 'You are on the Free Trial' : 'No paid plan yet'}</Text>
                <Text style={{ color: colors.inkSoft, fontSize: 12.5, marginTop: 6 }}>Pick a plan below to keep your properties and tenants after the trial.</Text>
              </View>
            )}

            {/* 2 · Usage against that plan */}
            <Text style={[styles.sectionHeading, { color: colors.inkSoft }]}>2 · YOUR USAGE</Text>
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <View style={styles.cardHeader}>
                <Text style={[styles.cardTitle, { color: colors.navy }]} numberOfLines={1}>Resource Quota &amp; Usage</Text>
                <View style={[styles.liveCapacityBadge, isDark && { backgroundColor: '#1E293B' }]}>
                  <Text style={[styles.liveCapacityBadgeText, { color: colors.inkSoft }]}>Live Capacity</Text>
                </View>
              </View>

              {/* Properties Gauge */}
              <QuotaMeter
                label="Properties"
                used={usage.properties.used}
                max={usage.properties.max}
                accentColor="#10B981"
              />

              {/* Units Gauge */}
              <QuotaMeter
                label="Units"
                used={usage.units.used}
                max={usage.units.max}
                accentColor="#3B82F6"
              />

              {/* Tenants Gauge */}
              <QuotaMeter
                label="Tenants"
                used={usage.tenants.used}
                max={usage.tenants.max}
                accentColor="#8B5CF6"
              />

              {/* Managers Gauge */}
              <QuotaMeter
                label="Managers"
                used={usage.managers.used}
                max={usage.managers.max}
                accentColor="#F59E0B"
              />

              {/* Staff Gauge */}
              <QuotaMeter
                label="Maintenance Staff"
                used={usage.staff.used}
                max={usage.staff.max}
                accentColor="#EC4899"
              />
            </View>


            {/* 3 · Compare and change */}
            <Text style={[styles.sectionHeading, { color: colors.inkSoft }]}>3 · COMPARE &amp; CHANGE PLAN</Text>
            {otherTiers.map((plan) => (
              <React.Fragment key={plan.id}>{renderTierCard(plan)}</React.Fragment>
            ))}

            {/* Popular Listing Boost Plans Section */}
            <View style={{ marginTop: 24, marginBottom: 8 }}>
              <Text style={[styles.sectionHeading, { color: colors.inkSoft, marginBottom: 4 }]}>
                🔥 POPULAR LISTING BOOST PLANS
              </Text>

              {isBoostPassActive && (
                <View
                  style={{
                    backgroundColor: isDark ? 'rgba(245, 158, 11, 0.15)' : '#FEF3C7',
                    borderWidth: 1,
                    borderColor: '#F59E0B',
                    borderRadius: 10,
                    padding: 12,
                    marginBottom: 12,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                    <Text style={{ fontSize: 14 }}>🔥</Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: isDark ? '#FBBF24' : '#B45309' }}>
                      Spotlight Pass Active ({ownerSettings?.popularBoostPlanName || 'Active Pass'})
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12, color: colors.navy, lineHeight: 17 }}>
                    All available listings are featured at the top of search until{' '}
                    <Text style={{ fontWeight: '700' }}>
                      {ownerSettings?.popularBoostUntil ? new Date(ownerSettings.popularBoostUntil).toLocaleDateString() : ''}
                    </Text>{' '}
                    ({boostPassDaysRemaining} {boostPassDaysRemaining === 1 ? 'day' : 'days'} remaining). You can toggle individual listings in your Portfolio.
                  </Text>
                </View>
              )}

              {/* 3 Boost Cards */}
              {boostPlans.map((bp) => (
                <View
                  key={bp.id}
                  style={[
                    styles.tierCard,
                    {
                      backgroundColor: colors.surface,
                      borderColor: bp.isPopular ? '#F59E0B' : colors.line,
                      padding: 14,
                      marginBottom: 10,
                    },
                    bp.isPopular && { borderWidth: 1.5 },
                  ]}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                    <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={[styles.tierName, { color: colors.navy, fontSize: 15 }]}>{bp.name}</Text>
                        {bp.isPopular && (
                          <View style={{ backgroundColor: '#F59E0B', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999 }}>
                            <Text style={{ color: '#FFFFFF', fontSize: 9, fontWeight: '800' }}>MOST POPULAR</Text>
                          </View>
                        )}
                      </View>
                      <Text style={{ fontSize: 12, color: bp.isPopular ? '#D97706' : colors.inkSoft, fontWeight: '600', marginTop: 2 }}>
                        ⏱ {bp.days} Days Duration
                      </Text>
                    </View>

                    <Text style={[styles.tierPricing, { fontSize: 20, flexShrink: 0 }]}>
                      ${bp.price}
                      <Text style={{ fontSize: 11, color: colors.inkSoft, fontWeight: '600' }}> USD</Text>
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={[
                      styles.tierSelectBtn,
                      {
                        backgroundColor: isBoostPassActive ? (isDark ? '#334155' : '#E2E8F0') : bp.isPopular ? '#10B981' : (isDark ? '#1E293B' : '#F1F5F9'),
                        borderWidth: isBoostPassActive ? 0 : bp.isPopular ? 0 : 1,
                        borderColor: colors.line,
                        alignItems: 'center',
                        justifyContent: 'center',
                        paddingVertical: 9,
                        borderRadius: 8,
                      },
                    ]}
                    disabled={isBoostPassActive}
                    onPress={() => {
                      setBuyingBoostPlan(bp);
                    }}
                    activeOpacity={0.85}
                  >
                    <Text
                      style={[
                        styles.tierSelectBtnText,
                        {
                          color: isBoostPassActive ? colors.inkSoft : bp.isPopular ? '#FFFFFF' : colors.navy,
                          fontWeight: '700',
                          fontSize: 13,
                        },
                      ]}
                    >
                      {isBoostPassActive ? `Pass Active (${boostPassDaysRemaining}d left · Locked)` : 'Buy'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </>
        ) : (
          <>
            <Text style={[styles.sectionHeading, { color: colors.inkSoft }]}>OFFICIAL PLATFORM INVOICES</Text>

            {myInvoices.length === 0 ? (
              <View style={[styles.emptyContainer, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                <Feather name="file-text" size={32} color={colors.inkSoft} />
                <Text style={[styles.emptyTitle, { color: colors.navy }]}>No Invoices Issued Yet</Text>
              </View>
            ) : (
              myInvoices.map((inv) => {
                const isPaid = inv.status === 'paid';
                return (
                  <TouchableOpacity
                    key={inv.id}
                    style={[styles.invoiceCard, { backgroundColor: colors.surface, borderColor: colors.line }]}
                    onPress={() => setSelectedInvoice(inv)}
                    activeOpacity={0.75}
                  >
                    <View style={styles.invoiceCardHead}>
                      <View>
                        <Text style={[styles.invoiceId, { color: colors.navy }]}>{inv.id}</Text>
                        <Text style={[styles.invoicePlanName, { color: colors.inkSoft }]}>{inv.planName} Tier</Text>
                      </View>
                      <View style={[styles.invoiceStatusBadge, isPaid ? styles.invPaidBadge : styles.invPendingBadge]}>
                        <Text style={[styles.invoiceStatusText, isPaid ? styles.invPaidText : styles.invPendingText]}>
                          {inv.status.toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <View style={[styles.invoiceCardBody, { borderTopColor: colors.line }]}>
                      <View>
                        <Text style={[styles.invoiceAmount, { color: colors.navy }]}>${inv.total.toFixed(2)} USD</Text>
                        {!!(inv.paymentMethod) && (
                          <Text style={{ fontSize: 11, color: '#0D9488', fontWeight: '600', marginTop: 2 }}>
                            Mode: {inv.paymentMethod}
                          </Text>
                        )}
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 6 }}>
                        <Text style={[styles.invoiceDate, { color: colors.inkSoft }]}>
                          {isPaid && inv.paidAt
                            ? `Paid on ${new Date(inv.paidAt).toLocaleDateString()}`
                            : `Issued: ${new Date(inv.issueDate).toLocaleDateString()}`}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TouchableOpacity
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              paddingHorizontal: 8,
                              paddingVertical: 4,
                              borderRadius: 6,
                              backgroundColor: colors.surfaceSunken,
                              borderWidth: 1,
                              borderColor: colors.line,
                            }}
                            onPress={() => handleDownloadInvoicePdf(inv)}
                            activeOpacity={0.75}
                          >
                            <Feather name="download" size={11} color={colors.navy} />
                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.navy }}>PDF</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              paddingHorizontal: 8,
                              paddingVertical: 4,
                              borderRadius: 6,
                              backgroundColor: colors.surfaceSunken,
                              borderWidth: 1,
                              borderColor: colors.line,
                            }}
                            onPress={() => handleShareInvoiceSummary(inv)}
                            activeOpacity={0.75}
                          >
                            <Feather name="share-2" size={11} color={colors.navy} />
                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.navy }}>Share</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </>
        )}

      {/* ─── Change / Upgrade Plan Modal ────────────────────────────────────── */}
      <Modal
        visible={isChangeModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!isProcessing) setIsChangeModalOpen(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.surface, borderTopColor: colors.line }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.line }]}>
              <Text style={[styles.modalTitle, { color: colors.navy }]}>Upgrade / Change Plan</Text>
              <TouchableOpacity onPress={() => setIsChangeModalOpen(false)} style={styles.modalCloseBtn}>
                <Feather name="x" size={20} color={colors.inkSoft} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 460 }}>
              {/* Plan Choice Selector */}
              <Text style={[styles.inputLabel, { color: colors.inkSoft }]}>Choose Subscription Tier</Text>
              <View style={styles.planSelectorRow}>
                {commercialPlans.map((p) => {
                  const isSel = selectedPlanName.toLowerCase() === p.name.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[
                        styles.planSelectPill,
                        { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: colors.line },
                        isSel && styles.planSelectPillActive,
                      ]}
                      onPress={() => setSelectedPlanName(p.name)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.planSelectPillTitle, { color: colors.navy }, isSel && styles.planSelectPillTitleActive]}>
                        {p.name}
                      </Text>
                      <Text style={[styles.planSelectPillPrice, isSel && styles.planSelectPillPriceActive]}>
                        ${p.price}/mo
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Billing Cycle Frequency (Monthly vs Annual dynamic discount) */}
              <View style={{ marginTop: 16 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={[styles.inputLabelNoMargin, { color: colors.inkSoft }]}>Billing Frequency</Text>
                  {billingCycle === 'annual' && annualDiscount > 0 && (
                    <View style={styles.savingsBadge}>
                      <Text style={styles.savingsBadgeText}>✓ {annualDiscount}% Savings Applied</Text>
                    </View>
                  )}
                </View>
                <View style={[styles.cycleToggleWrap, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                  <TouchableOpacity
                    style={[styles.cycleBtn, billingCycle === 'monthly' && [styles.cycleBtnActive, { backgroundColor: colors.surface }]]}
                    onPress={() => setBillingCycle('monthly')}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.cycleBtnText, billingCycle === 'monthly' && [styles.cycleBtnTextActive, { color: colors.navy }]]}>
                      Monthly
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.cycleBtn, billingCycle === 'annual' && [styles.cycleBtnActive, { backgroundColor: colors.surface }]]}
                    onPress={() => setBillingCycle('annual')}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.cycleBtnText, billingCycle === 'annual' && [styles.cycleBtnTextActive, { color: colors.navy }]]}>
                      {annualDiscount > 0 ? `Annual (Save ${annualDiscount}%)` : 'Annual'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Downgrade Violations Warning */}
              {downgradeViolations.length > 0 && (
                <View style={styles.violationWarning}>
                  <Feather name="alert-triangle" size={16} color="#DC2626" style={{ marginRight: 8 }} />
                  <Text style={styles.violationWarningText}>
                    Cannot switch to {targetPlanObj?.name}: Your portfolio uses {downgradeViolations.join(', ')}. Archive or delete excess entities first.
                  </Text>
                </View>
              )}

              {/* Duplicate Active Subscription Notice */}
              {isSamePlanAndCycle && (
                <View
                  style={{
                    backgroundColor: isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.1)',
                    borderWidth: 1,
                    borderColor: '#10B981',
                    borderRadius: 10,
                    padding: 12,
                    marginTop: 12,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                    <Ionicons name="checkmark-circle" size={16} color="#10B981" style={{ marginRight: 6 }} />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#10B981' }}>Current Active Plan</Text>
                  </View>
                  <Text style={{ fontSize: 12, color: colors.navy, lineHeight: 17 }}>
                    You are already subscribed to the {currentPlan?.name} tier on {billingCycle === 'annual' ? 'an Annual' : 'a Monthly'} billing cycle.
                    {ownerSettings?.subscriptionEndsAt ? ` Active through ${new Date(ownerSettings.subscriptionEndsAt).toLocaleDateString()}.` : ''}
                  </Text>
                </View>
              )}

              {/* Payment Gateway Engine Selector (Web/Android only; iOS compliant info card) */}
              {!isSamePlanAndCycle && (Platform.OS === 'ios' ? (
                <View style={{ marginTop: 16, padding: 14, backgroundColor: isDark ? '#1E293B' : '#F0F9FF', borderRadius: 10, borderWidth: 1, borderColor: '#BAE6FD' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                    <Feather name="shield" size={16} color="#0284C7" style={{ marginRight: 6 }} />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#0369A1' }}>Multiplatform Organization Plan</Text>
                  </View>
                  <Text style={{ fontSize: 11.5, color: '#0C4A6E', lineHeight: 17 }}>
                    Owner subscriptions are managed at the organization account level.
                  </Text>
                </View>
              ) : (
                <View style={{ marginTop: 16 }}>
                  <Text style={[styles.inputLabel, { color: colors.inkSoft, marginBottom: 8 }]}>Select Payment Gateway Engine</Text>

                  {/* Dropdown trigger */}
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: 12,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: colors.line,
                      backgroundColor: colors.surface,
                    }}
                    onPress={() => setIsGatewayDropdownOpen((prev) => !prev)}
                    activeOpacity={0.8}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                      <Feather
                        name={(availableGateways.find((gw) => gw.key === selectedGateway)?.icon as any) || 'credit-card'}
                        size={18}
                        color={colors.navy}
                      />
                      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.navy }}>
                        {availableGateways.find((gw) => gw.key === selectedGateway)?.title || 'Select Gateway'}
                      </Text>
                    </View>
                    <Feather name={isGatewayDropdownOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.inkSoft} />
                  </TouchableOpacity>

                  {/* Dropdown options */}
                  {isGatewayDropdownOpen && (
                    <View
                      style={{
                        marginTop: 4,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: colors.line,
                        backgroundColor: colors.surface,
                        overflow: 'hidden',
                      }}
                    >
                      {availableGateways.map((gw) => {
                        const isSel = selectedGateway === gw.key;
                        return (
                          <TouchableOpacity
                            key={gw.key}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: 12,
                              backgroundColor: isSel ? (isDark ? '#1E293B' : 'rgba(16, 185, 129, 0.08)') : colors.surface,
                              borderBottomWidth: 1,
                              borderBottomColor: colors.line,
                            }}
                            onPress={() => {
                              setSelectedGateway(gw.key);
                              setIsGatewayDropdownOpen(false);
                            }}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                              <Feather name={gw.icon as any} size={16} color={isSel ? '#10B981' : colors.inkSoft} />
                              <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 13, fontWeight: isSel ? '700' : '500', color: colors.navy }}>
                                  {gw.title}
                                </Text>
                                <Text style={{ fontSize: 11, color: colors.inkSoft }}>{gw.description}</Text>
                              </View>
                            </View>
                            {isSel && <Ionicons name="checkmark" size={18} color="#10B981" />}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              ))}

              {/* Price Breakdown Summary */}
              <View style={[styles.summaryBox, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: colors.line }]}>
                <View style={styles.summaryRow}>
                  <Text style={[styles.summaryLabel, { color: colors.inkSoft }]}>Subscription Fee:</Text>
                  <Text style={[styles.summaryValue, { color: colors.navy }]}>${effectivePrice}.00 USD</Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={[styles.summaryLabel, { color: colors.inkSoft }]}>Billing Cycle:</Text>
                  <Text style={[styles.summaryValue, { color: colors.navy }]}>
                    {billingCycle === 'annual'
                      ? (annualDiscount > 0 ? `12 Months (${annualDiscount}% Off)` : '12 Months')
                      : 'Monthly'}
                  </Text>
                </View>
                <View style={[styles.summaryRow, { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8, marginTop: 4 }]}>
                  <Text style={[styles.summaryTotalLabel, { color: colors.navy }]}>Total Due Today:</Text>
                  <Text style={styles.summaryTotalValue}>${effectivePrice}.00 USD</Text>
                </View>
              </View>
            </ScrollView>

            {/* Modal Actions */}
            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={[styles.cancelBtn, isDark && { backgroundColor: '#1E293B' }]}
                onPress={() => setIsChangeModalOpen(false)}
                disabled={isProcessing}
              >
                <Text style={[styles.cancelBtnText, isDark && { color: '#E2E8F0' }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.confirmPayBtn,
                  (downgradeViolations.length > 0 || isSamePlanAndCycle) && { opacity: 0.6, backgroundColor: isSamePlanAndCycle ? '#10B981' : undefined }
                ]}
                onPress={handleExecuteCheckout}
                disabled={isProcessing || downgradeViolations.length > 0 || isSamePlanAndCycle}
                activeOpacity={0.85}
              >
                {isProcessing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmPayBtnText}>
                    {isSamePlanAndCycle ? 'Current Active Plan' : `Confirm & Activate ($${effectivePrice})`}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ─── Receipt Modal ─────────────────────────────────────────────────── */}
      <Modal
        visible={!!selectedInvoice}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedInvoice(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.surface, borderTopColor: colors.line }]}>
            {selectedInvoice && (
              <>
                <View style={[styles.modalHeader, { borderBottomColor: colors.line }]}>
                  <View>
                    <PropithubLogo size={20} showText={true} />
                    <Text style={[styles.modalTitle, { color: colors.navy }]}>Tax Invoice Receipt</Text>
                    <Text style={{ color: colors.inkSoft, fontSize: 12, marginTop: 2 }}>{selectedInvoice.id}</Text>
                  </View>
                  <TouchableOpacity onPress={() => setSelectedInvoice(null)} style={[styles.modalCloseBtn, isDark && { backgroundColor: '#1E293B' }]}>
                    <Feather name="x" size={20} color={colors.inkSoft} />
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ maxHeight: 480 }} showsVerticalScrollIndicator={false}>
                  <MobilePlatformInvoiceDocument
                    invoice={selectedInvoice}
                    template={state.platformInvoiceTemplate}
                  />
                </ScrollView>

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                  <TouchableOpacity
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      paddingVertical: 11,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: colors.line,
                      backgroundColor: colors.surfaceSunken,
                    }}
                    onPress={() => handleDownloadInvoicePdf(selectedInvoice)}
                    activeOpacity={0.8}
                  >
                    <Feather name="download" size={14} color={colors.navy} />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.navy }}>PDF</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      paddingVertical: 11,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: colors.line,
                      backgroundColor: colors.surfaceSunken,
                    }}
                    onPress={() => handleShareInvoiceSummary(selectedInvoice)}
                    activeOpacity={0.8}
                  >
                    <Feather name="share-2" size={14} color={colors.navy} />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.navy }}>Share</Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.closeReceiptBtn}
                  onPress={() => setSelectedInvoice(null)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.closeReceiptBtnText}>Close Receipt</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Change Owner Billing Payment Method Modal */}
      <Modal
        visible={isChangePaymentMethodOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!isProcessing) setIsChangePaymentMethodOpen(false);
        }}
      >
        <KeyboardAvoidingView
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          enabled={Platform.OS !== 'web'}
        >
          <View style={{ backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, maxHeight: '85%' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: colors.navy }}>Change Subscription Billing Method</Text>
              <TouchableOpacity onPress={() => { if (!isProcessing) setIsChangePaymentMethodOpen(false); }}>
                <Feather name="x" size={20} color={colors.inkSoft} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

              {Platform.OS === 'ios' ? (
                <View style={{ padding: 14, backgroundColor: isDark ? '#1E293B' : '#F0F9FF', borderRadius: 10, borderWidth: 1, borderColor: '#BAE6FD', marginBottom: 14 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                    <Feather name="shield" size={16} color="#0284C7" style={{ marginRight: 6 }} />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#0369A1' }}>Enterprise Billing Portal</Text>
                  </View>
                  <Text style={{ fontSize: 11.5, color: isDark ? '#CBD5E1' : '#0C4A6E', lineHeight: 17 }}>
                    Owner billing methods are managed at the organization account level.
                  </Text>
                </View>
              ) : (
                <>
                  {/* Dropdown trigger */}
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: 12,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: colors.line,
                      backgroundColor: colors.surfaceSunken,
                      marginBottom: isNewGatewayDropdownOpen ? 4 : 12,
                    }}
                    onPress={() => setIsNewGatewayDropdownOpen((prev) => !prev)}
                    activeOpacity={0.8}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                      <Feather
                        name={(availableGateways.find((gw) => gw.key === selectedNewGateway)?.icon as any) || 'credit-card'}
                        size={18}
                        color={colors.navy}
                      />
                      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.navy }}>
                        {availableGateways.find((gw) => gw.key === selectedNewGateway)?.title || 'Select Gateway'}
                      </Text>
                    </View>
                    <Feather name={isNewGatewayDropdownOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.inkSoft} />
                  </TouchableOpacity>

                  {/* Dropdown options */}
                  {isNewGatewayDropdownOpen && (
                    <View
                      style={{
                        marginBottom: 12,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: colors.line,
                        backgroundColor: colors.surface,
                        overflow: 'hidden',
                      }}
                    >
                      {availableGateways.map((gw) => {
                        const isSelected = selectedNewGateway === gw.key;
                        return (
                          <TouchableOpacity
                            key={gw.key}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: 12,
                              backgroundColor: isSelected ? 'rgba(197, 160, 89, 0.12)' : colors.surface,
                              borderBottomWidth: 1,
                              borderBottomColor: colors.line,
                            }}
                            onPress={() => {
                              setSelectedNewGateway(gw.key);
                              setIsNewGatewayDropdownOpen(false);
                            }}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                              <Feather name={gw.icon as any} size={16} color={isSelected ? colors.brass : colors.inkSoft} />
                              <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 13, fontWeight: isSelected ? '700' : '500', color: colors.navy }}>{gw.title}</Text>
                                <Text style={{ fontSize: 11, color: colors.inkSoft }}>{gw.description}</Text>
                              </View>
                            </View>
                            {isSelected && <Ionicons name="checkmark" size={18} color={colors.brass} />}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}

                  {/* Gateway SDK Info / Optional Prefill */}
                  <View style={{ backgroundColor: colors.surfaceSunken, borderRadius: 10, padding: 14, marginVertical: 10, borderWidth: 1, borderColor: colors.line }}>
                    
                    {selectedNewGateway === 'razorpay' && (
                      <View style={{ gap: 10 }}>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TouchableOpacity
                            style={{
                              flex: 1,
                              paddingVertical: 7,
                              borderRadius: 6,
                              alignItems: 'center',
                              backgroundColor: mandateRzpSubMode === 'card' ? '#ECFDF5' : colors.surface,
                              borderWidth: 1,
                              borderColor: mandateRzpSubMode === 'card' ? '#10B981' : colors.line,
                            }}
                            onPress={() => setMandateRzpSubMode('card')}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: mandateRzpSubMode === 'card' ? '#065F46' : colors.inkSoft }}>Debit / Credit Card</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={{
                              flex: 1,
                              paddingVertical: 7,
                              borderRadius: 6,
                              alignItems: 'center',
                              backgroundColor: mandateRzpSubMode === 'upi' ? '#ECFDF5' : colors.surface,
                              borderWidth: 1,
                              borderColor: mandateRzpSubMode === 'upi' ? '#10B981' : colors.line,
                            }}
                            onPress={() => setMandateRzpSubMode('upi')}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: mandateRzpSubMode === 'upi' ? '#065F46' : colors.inkSoft }}>UPI AutoPay</Text>
                          </TouchableOpacity>
                        </View>
                        {mandateRzpSubMode === 'upi' ? (
                          <TextInput
                            style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 6, padding: 10, fontSize: 13, color: colors.ink }}
                            placeholder="Optional UPI ID (e.g. owner@okhdfcbank)"
                            placeholderTextColor={colors.placeholder}
                            autoCapitalize="none"
                            value={mandateUpiId}
                            onChangeText={setMandateUpiId}
                          />
                        ) : null}
                      </View>
                    )}

                    {selectedNewGateway === 'easebuzz' && (
                      <View style={{ gap: 8 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.navy }}>e-NACH NetBanking ({mandateBankName})</Text>
                        <TextInput
                          style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 6, padding: 10, fontSize: 13, color: colors.ink }}
                          placeholder="Optional Account Number Label"
                          placeholderTextColor={colors.placeholder}
                          keyboardType="numeric"
                          value={mandateAccountNum}
                          onChangeText={setMandateAccountNum}
                        />
                      </View>
                    )}

                    {selectedNewGateway === 'paypal' && (
                      <View style={{ gap: 8 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.navy }}>PayPal Account Email</Text>
                        <TextInput
                          style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 6, padding: 10, fontSize: 13, color: colors.ink }}
                          placeholder="owner@example.com"
                          placeholderTextColor={colors.placeholder}
                          autoCapitalize="none"
                          keyboardType="email-address"
                          value={mandatePaypalEmail}
                          onChangeText={setMandatePaypalEmail}
                        />
                      </View>
                    )}
                  </View>

                  {!isGatewayConfigured(selectedNewGateway) && (
                    <View
                      style={{
                        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
                        borderWidth: 1,
                        borderColor: '#FCA5A5',
                        borderRadius: 8,
                        padding: 10,
                        marginBottom: 10,
                      }}
                    >
                      <Text style={{ fontSize: 11.5, color: isDark ? '#FCA5A5' : '#B91C1C', lineHeight: 16 }}>
                        Live {selectedNewGateway.toUpperCase()} credentials are not configured in Platform Gateway Settings. Configure gateway keys to authorize a billing method.
                      </Text>
                    </View>
                  )}

                  {/* Consent Toggle */}
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginVertical: 8 }}
                    onPress={() => setMandateConsentChecked(!mandateConsentChecked)}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name={mandateConsentChecked ? 'checkbox' : 'square-outline'}
                      size={18}
                      color={mandateConsentChecked ? '#10B981' : colors.inkSoft}
                      style={{ marginTop: 2 }}
                    />
                    <Text style={{ flex: 1, fontSize: 11, color: colors.ink, lineHeight: 16 }}>
                      I authorize Propithub to register an automated recurring subscription mandate on this payment instrument via the selected live gateway.
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={{
                      backgroundColor: isGatewayConfigured(selectedNewGateway) ? colors.brass : colors.inkMuted,
                      paddingVertical: 12,
                      borderRadius: 8,
                      alignItems: 'center',
                      marginTop: 8,
                      marginBottom: 10,
                      opacity: isProcessing || !isGatewayConfigured(selectedNewGateway) ? 0.65 : 1,
                    }}
                    disabled={isProcessing || !isGatewayConfigured(selectedNewGateway)}
                    onPress={handleAuthorizeLiveGatewayMandate}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '700', color: '#FFFFFF' }}>
                      {isProcessing
                        ? 'Connecting to Gateway...'
                        : isGatewayConfigured(selectedNewGateway)
                          ? `Authorize via ${availableGateways.find((gw) => gw.key === selectedNewGateway)?.shortTitle || selectedNewGateway}`
                          : 'Gateway Keys Required'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ─── POPULAR BOOST / SPOTLIGHT PASS CHECKOUT MODAL ─── */}
      <Modal
        visible={Boolean(buyingBoostPlan)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isProcessingBoost) setBuyingBoostPlan(null);
        }}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View
            style={{
              backgroundColor: colors.surface,
              borderRadius: 16,
              padding: 20,
              width: '100%',
              maxWidth: 420,
              borderWidth: 1,
              borderColor: colors.line,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.15,
              shadowRadius: 12,
              elevation: 8,
            }}
          >
            {/* Header */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, marginRight: 8 }}>
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    backgroundColor: '#FEF3C7',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 16 }}>🔥</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: colors.navy }} numberOfLines={1}>
                    Spotlight Pass Checkout
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.inkSoft }}>
                    {buyingBoostPlan?.name} · {buyingBoostPlan?.days} Days
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => {
                  if (!isProcessingBoost) setBuyingBoostPlan(null);
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                disabled={isProcessingBoost}
              >
                <Feather name="x" size={20} color={colors.inkSoft} />
              </TouchableOpacity>
            </View>

            {/* Price Card */}
            <View
              style={{
                backgroundColor: colors.surfaceSunken,
                borderRadius: 12,
                padding: 14,
                marginBottom: 14,
                borderWidth: 1,
                borderColor: colors.line,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.navy }}>{buyingBoostPlan?.name}</Text>
                <Text style={{ fontSize: 20, fontWeight: '800', color: '#D97706' }}>
                  {format(buyingBoostPlan?.price || 0, 'USD')}
                </Text>
              </View>
              <Text style={{ fontSize: 11.5, color: colors.inkSoft, lineHeight: 16 }}>
                Boosts <Text style={{ fontWeight: '700', color: colors.navy }}>all your vacant & public listings</Text> to 🔥 Popular status for {buyingBoostPlan?.days} consecutive days.
              </Text>
            </View>

            {/* Benefits */}
            <View style={{ gap: 8, marginBottom: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Feather name="check-circle" size={14} color="#10B981" />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Feather name="check-circle" size={14} color="#10B981" />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Feather name="check-circle" size={14} color="#10B981" />
                <Text style={{ fontSize: 12, color: colors.ink, flex: 1 }}>
                  Valid for full {buyingBoostPlan?.days} days ({buyingBoostPlan ? Math.round(((buyingBoostPlan.price || 0) / buyingBoostPlan.days) * 100) / 100 : 0}/day)
                </Text>
              </View>
            </View>

            {/* Payment Method Selector (iOS compliant notice) */}
            {Platform.OS === 'ios' ? (
              <View style={{ padding: 14, backgroundColor: isDark ? '#1E293B' : '#F0F9FF', borderRadius: 10, borderWidth: 1, borderColor: '#BAE6FD', marginBottom: 16 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                  <Feather name="shield" size={16} color="#0284C7" style={{ marginRight: 6 }} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#0369A1' }}>Organization Add-On Management</Text>
                </View>
                <Text style={{ fontSize: 11.5, color: isDark ? '#CBD5E1' : '#0C4A6E', lineHeight: 17 }}>
                  Spotlight Pass purchases are not available in this app.
                </Text>
              </View>
            ) : (
              <>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 18 }}>
                  {[
                    { key: 'stripe', label: 'Stripe', icon: 'credit-card' },
                    { key: 'razorpay', label: 'Razorpay', icon: 'zap' },
                    { key: 'easebuzz', label: 'Easebuzz', icon: 'shield' },
                    { key: 'paypal', label: 'PayPal', icon: 'dollar-sign' },
                  ].map((gw) => {
                    const isSelected = boostGateway === gw.key;
                    return (
                      <TouchableOpacity
                        key={gw.key}
                        style={{
                          flex: 1,
                          paddingVertical: 10,
                          paddingHorizontal: 4,
                          borderRadius: 8,
                          borderWidth: 1.5,
                          borderColor: isSelected ? '#D97706' : colors.line,
                          backgroundColor: isSelected ? 'rgba(217, 119, 6, 0.08)' : colors.surfaceSunken,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        onPress={() => setBoostGateway(gw.key as any)}
                        disabled={isProcessingBoost}
                        activeOpacity={0.8}
                      >
                        <Feather
                          name={gw.icon as any}
                          size={15}
                          color={isSelected ? '#D97706' : colors.inkSoft}
                          style={{ marginBottom: 4 }}
                        />
                        <Text
                          style={{
                            fontSize: 10.5,
                            fontWeight: isSelected ? '700' : '500',
                            color: isSelected ? '#D97706' : colors.ink,
                          }}
                          numberOfLines={1}
                        >
                          {gw.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}

            {/* Action Buttons */}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: colors.line,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.surfaceSunken,
                }}
                onPress={() => {
                  if (!isProcessingBoost) setBuyingBoostPlan(null);
                }}
                disabled={isProcessingBoost}
              >
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.ink }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{
                  flex: 2,
                  paddingVertical: 12,
                  borderRadius: 8,
                  backgroundColor: isProcessingBoost ? colors.inkSoft : '#D97706',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexDirection: 'row',
                  gap: 6,
                }}
                onPress={handleConfirmBoostPurchase}
                disabled={isProcessingBoost}
                activeOpacity={0.85}
              >
                {isProcessingBoost && <ActivityIndicator size="small" color="#FFFFFF" />}
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#FFFFFF' }}>
                  {isProcessingBoost
                    ? 'Processing...'
                    : `Pay ${format(buyingBoostPlan?.price || 0, 'USD')}`}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScreenContainer>
  );
};

// ─── Subcomponent: Quota Meter ────────────────────────────────────────────────
const QuotaMeter: React.FC<{
  label: string;
  used: number;
  max: number;
  accentColor: string;
}> = ({ label, used, max, accentColor }) => {
  const { colors, isDark } = useMobileTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const isUnlimited = max >= 999;
  const pct = isUnlimited ? Math.min(100, used * 10) : Math.min(100, (used / Math.max(1, max)) * 100);

  return (
    <View style={styles.meterContainer}>
      <View style={styles.meterLabelsRow}>
        <Text style={[styles.meterLabel, { color: colors.inkSoft }]}>{label}</Text>
        <Text style={styles.meterValue}>
          <Text style={{ fontWeight: '700', color: colors.navy }}>{used}</Text>
          <Text style={{ color: colors.inkMuted }}> / {isUnlimited ? 'Unlimited' : max}</Text>
        </Text>
      </View>
      <View style={[styles.meterTrack, { backgroundColor: isDark ? colors.surfaceSunken : '#F1F5F9' }]}>
        <View style={[styles.meterFill, { width: `${pct}%`, backgroundColor: accentColor }]} />
      </View>
    </View>
  );
};

// ─── Stylesheet matching Helpdesk & Reputation screens ───────────────────────
const createStyles = (colors: any, isDark: boolean) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
      backgroundColor: colors.surface,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
    },
    backBtn: {
      marginRight: 10,
      padding: 6,
      borderRadius: 8,
      backgroundColor: isDark ? colors.surfaceSunken : '#F1F5F9',
    },
    logoBadge: {
      width: 36,
      height: 36,
      borderRadius: 8,
      backgroundColor: '#ECFDF5',
      borderWidth: 1,
      borderColor: '#A7F3D0',
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 10,
    },
    headerTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: colors.navy,
    },
    headerSub: {
      fontSize: 12,
      color: colors.inkSoft,
    },
    ownerBadge: {
      backgroundColor: isDark ? colors.surfaceSunken : '#F1F5F9',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: colors.line,
    },
    ownerBadgeText: {
      fontSize: 10.5,
      fontWeight: '700',
      color: colors.navy,
    },
    scroll: {
      flex: 1,
      backgroundColor: isDark ? colors.surfaceSunken : '#F8FAFC',
    },
    content: {
      padding: 18,
      paddingBottom: 40,
    },
    supportDarkCard: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.line,
    },
    heroTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 6,
    },
    heroEyebrow: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.inkSoft,
      letterSpacing: 0.8,
    },
    bannerHeading: {
      fontSize: 20,
      fontWeight: '800',
      color: colors.navy,
      marginTop: 2,
      marginBottom: 4,
    },
    bannerSub: {
      fontSize: 12.5,
      color: colors.inkSoft,
      lineHeight: 18,
      marginBottom: 14,
    },
    heroBtnRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexWrap: 'wrap',
    },
    raiseTicketBtn: {
      backgroundColor: '#10B981',
      borderRadius: 8,
      paddingVertical: 10,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
      minWidth: 140,
      justifyContent: 'center',
    },
    raiseTicketBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    cancelRenewBtn: {
      backgroundColor: isDark ? colors.surfaceSunken : '#F8FAFC',
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: 8,
      paddingVertical: 10,
      paddingHorizontal: 12,
      flexShrink: 1,
      alignItems: 'center',
    },
    cancelRenewBtnText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.inkSoft,
    },
    statusBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    statusBadgeActive: {
      backgroundColor: '#DCFCE7',
    },
    statusBadgeTrial: {
      backgroundColor: '#EFF6FF',
    },
    statusBadgeExpired: {
      backgroundColor: '#FEE2E2',
    },
    statusBadgeText: {
      fontSize: 10.5,
      fontWeight: '700',
      letterSpacing: 0.4,
    },
    statusBadgeTextActive: {
      color: '#15803D',
    },
    statusBadgeTextTrial: {
      color: '#1D4ED8',
    },
    statusBadgeTextExpired: {
      color: '#DC2626',
    },
    tabContainer: {
      flexDirection: 'row',
      backgroundColor: '#E2E8F0',
      borderRadius: 10,
      padding: 3,
      marginBottom: 16,
    },
    tabButton: {
      flex: 1,
      paddingVertical: 8,
      alignItems: 'center',
      borderRadius: 8,
    },
    tabButtonActive: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line,
    },
    tabText: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSoft,
    },
    tabTextActive: {
      color: colors.navy,
      fontWeight: '700',
    },
    sectionHeading: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.inkSoft,
      letterSpacing: 0.5,
      marginTop: 6,
      marginBottom: 12,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 16,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: colors.line,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    cardTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.navy,
      flex: 1,
      marginRight: 8,
    },
    liveCapacityBadge: {
      backgroundColor: isDark ? colors.surfaceSunken : '#F1F5F9',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    liveCapacityBadgeText: {
      color: colors.inkSoft,
      fontSize: 11,
      fontWeight: '600',
    },
    meterContainer: {
      marginTop: 10,
    },
    meterLabelsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 5,
    },
    meterLabel: {
      fontSize: 12.5,
      color: colors.ink,
      fontWeight: '600',
    },
    meterValue: {
      fontSize: 12.5,
    },
    meterTrack: {
      height: 7,
      backgroundColor: isDark ? colors.surfaceSunken : '#F1F5F9',
      borderRadius: 4,
      overflow: 'hidden',
    },
    meterFill: {
      height: '100%',
      borderRadius: 4,
    },
    tierCard: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 16,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: colors.line,
    },
    tierCardCurrent: {
      borderColor: '#10B981',
      backgroundColor: '#F0FDF4',
    },
    tierHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    tierName: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.navy,
    },
    tierPricing: {
      fontSize: 18,
      fontWeight: '800',
      color: '#10B981',
      marginTop: 2,
    },
    tierPeriod: {
      fontSize: 12,
      color: colors.inkSoft,
      fontWeight: '400',
    },
    currentTierPill: {
      backgroundColor: '#DCFCE7',
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: '#BBF7D0',
    },
    currentTierPillText: {
      color: '#15803D',
      fontSize: 11,
      fontWeight: '700',
    },
    tierChip: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    tierChipText: {
      fontSize: 9.5,
      fontWeight: '800',
      letterSpacing: 0.4,
    },
    tierSelectBtn: {
      backgroundColor: '#10B981',
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 8,
    },
    tierSelectBtnText: {
      color: '#FFFFFF',
      fontWeight: '700',
      fontSize: 12.5,
    },
    tierLimitsGrid: {
      borderTopWidth: 1,
      borderTopColor: colors.line,
      paddingTop: 12,
      marginTop: 8,
    },
    tierLimitsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    tierLimitItem: {
      flex: 1,
      alignItems: 'center',
      paddingHorizontal: 4,
    },
    tierLimitValue: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.navy,
    },
    tierLimitLabel: {
      fontSize: 10.5,
      color: colors.inkSoft,
      marginTop: 2,
      fontWeight: '500',
    },
    emptyContainer: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 40,
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.line,
    },
    emptyTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.ink,
      marginTop: 10,
    },
    emptySub: {
      fontSize: 12,
      color: colors.inkSoft,
      marginTop: 4,
      textAlign: 'center',
      paddingHorizontal: 20,
    },
    invoiceCard: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 14,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: colors.line,
    },
    invoiceCardHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    invoiceId: {
      fontSize: 13,
      fontWeight: '700',
      fontFamily: 'monospace',
      color: colors.navy,
    },
    invoicePlanName: {
      fontSize: 12,
      color: colors.inkSoft,
      marginTop: 1,
    },
    invoiceStatusBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 5,
    },
    invPaidBadge: {
      backgroundColor: '#DCFCE7',
    },
    invPaidText: {
      color: '#15803D',
      fontWeight: '700',
      fontSize: 10,
    },
    invPendingBadge: {
      backgroundColor: '#FEF3C7',
    },
    invPendingText: {
      color: '#B45309',
      fontWeight: '700',
      fontSize: 10,
    },
    invoiceStatusText: {
      fontSize: 10,
      fontWeight: '700',
    },
    invoiceCardBody: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.line,
      paddingTop: 8,
    },
    invoiceAmount: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.navy,
    },
    invoiceDate: {
      fontSize: 11.5,
      color: colors.inkSoft,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(15, 23, 42, 0.75)',
      justifyContent: 'flex-end',
    },
    modalContent: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 20,
      borderTopWidth: 1,
      borderTopColor: colors.line,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 14,
      paddingBottom: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
    },
    modalTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.navy,
    },
    modalCloseBtn: {
      padding: 4,
      borderRadius: 6,
      backgroundColor: isDark ? colors.surfaceSunken : '#F1F5F9',
    },
    inputLabel: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.ink,
      marginBottom: 8,
    },
    inputLabelNoMargin: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.ink,
    },
    planSelectorRow: {
      flexDirection: 'row',
      gap: 8,
    },
    planSelectPill: {
      flex: 1,
      backgroundColor: isDark ? colors.surfaceSunken : '#F8FAFC',
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: 10,
      padding: 10,
      alignItems: 'center',
    },
    planSelectPillActive: {
      borderColor: '#10B981',
      backgroundColor: '#F0FDF4',
    },
    planSelectPillTitle: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.inkSoft,
    },
    planSelectPillTitleActive: {
      color: colors.navy,
    },
    planSelectPillPrice: {
      fontSize: 11,
      color: colors.inkSoft,
      marginTop: 2,
    },
    planSelectPillPriceActive: {
      color: '#15803D',
      fontWeight: '700',
    },
    savingsBadge: {
      backgroundColor: '#DCFCE7',
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 5,
    },
    savingsBadgeText: {
      color: '#15803D',
      fontSize: 10.5,
      fontWeight: '700',
    },
    cycleToggleWrap: {
      flexDirection: 'row',
      backgroundColor: isDark ? colors.surfaceSunken : '#F1F5F9',
      borderRadius: 8,
      padding: 3,
    },
    cycleBtn: {
      flex: 1,
      paddingVertical: 7,
      alignItems: 'center',
      borderRadius: 6,
    },
    cycleBtnActive: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line,
    },
    cycleBtnText: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.inkSoft,
    },
    cycleBtnTextActive: {
      color: colors.navy,
      fontWeight: '700',
    },
    violationWarning: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#FEF2F2',
      borderWidth: 1,
      borderColor: '#FECACA',
      padding: 10,
      borderRadius: 8,
      marginTop: 12,
    },
    violationWarningText: {
      flex: 1,
      fontSize: 11.5,
      color: '#DC2626',
      lineHeight: 16,
    },
    gatewaysList: {
      gap: 8,
    },
    gatewayCard: {
      backgroundColor: isDark ? colors.surfaceSunken : '#F8FAFC',
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: 10,
      padding: 10,
    },
    gatewayCardActive: {
      borderColor: '#10B981',
      backgroundColor: '#F0FDF4',
    },
    gwIconWrap: {
      width: 32,
      height: 32,
      borderRadius: 8,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line,
      alignItems: 'center',
      justifyContent: 'center',
    },
    gwIconWrapActive: {
      borderColor: '#BBF7D0',
      backgroundColor: '#DCFCE7',
    },
    gwTitle: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.navy,
    },
    gwTitleActive: {
      color: colors.navy,
    },
    gwDesc: {
      fontSize: 11,
      color: colors.inkSoft,
      marginTop: 1,
    },
    gwBadge: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    gwBadgeText: {
      fontSize: 9.5,
      fontWeight: '700',
    },
    summaryBox: {
      backgroundColor: isDark ? colors.surfaceSunken : '#F8FAFC',
      borderRadius: 10,
      padding: 12,
      marginTop: 14,
      borderWidth: 1,
      borderColor: colors.line,
    },
    summaryRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 3,
    },
    summaryLabel: {
      fontSize: 12,
      color: colors.inkSoft,
    },
    summaryValue: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.navy,
    },
    summaryTotalLabel: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.navy,
    },
    summaryTotalValue: {
      fontSize: 15,
      fontWeight: '800',
      color: '#10B981',
    },
    modalFooter: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 14,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.line,
    },
    cancelBtn: {
      flex: 1,
      paddingVertical: 11,
      alignItems: 'center',
      borderRadius: 8,
      backgroundColor: isDark ? colors.surfaceSunken : '#F1F5F9',
    },
    cancelBtnText: {
      color: colors.inkSoft,
      fontWeight: '600',
      fontSize: 13,
    },
    confirmPayBtn: {
      flex: 2,
      paddingVertical: 11,
      alignItems: 'center',
      borderRadius: 8,
      backgroundColor: '#10B981',
    },
    confirmPayBtnText: {
      color: '#FFFFFF',
      fontWeight: '700',
      fontSize: 13,
    },
    receiptBox: {
      backgroundColor: isDark ? colors.surfaceSunken : '#F8FAFC',
      borderRadius: 10,
      padding: 12,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: colors.line,
    },
    receiptSectionTitle: {
      fontSize: 10.5,
      fontWeight: '700',
      color: colors.inkSoft,
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      marginBottom: 6,
    },
    receiptTextBold: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.navy,
    },
    receiptText: {
      fontSize: 12,
      color: colors.ink,
      marginTop: 2,
    },
    receiptTextMuted: {
      fontSize: 11,
      color: colors.inkSoft,
      marginTop: 2,
    },
    closeReceiptBtn: {
      backgroundColor: '#10B981',
      paddingVertical: 11,
      borderRadius: 8,
      alignItems: 'center',
      marginTop: 12,
    },
    closeReceiptBtnText: {
      color: '#FFFFFF',
      fontWeight: '700',
      fontSize: 13,
    },
  });
