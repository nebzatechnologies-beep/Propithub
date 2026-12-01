import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  buildInviteLink,
  buildLinkedInUrl,
  buildWhatsAppUrl,
  getReferralCode,
} from '../../lib/referral';

export const InviteLandlordCard: React.FC = () => {
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);
  if (!user || user.role !== 'owner') return null;

  const link = buildInviteLink(getReferralCode(user.id));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy your invite link', link);
    }
  };

  return (
    <div
      className="card"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        marginBottom: 16,
      }}
    >
      <div style={{ minWidth: 0, flex: '1 1 240px' }}>
        <div style={{ fontWeight: 800, fontSize: 15 }}>Invite a landlord friend</div>
        <div style={{ fontSize: 12.5, opacity: 0.75, marginTop: 2 }}>
          Share your link. They get a 14-day free trial, and we record that you invited them.
        </div>
        <div
          style={{
            marginTop: 8,
            fontFamily: 'monospace',
            fontSize: 12,
            overflowWrap: 'anywhere',
            opacity: 0.85,
          }}
        >
          {link}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn" onClick={copy}>
          {copied ? 'Copied' : 'Copy link'}
        </button>
        <a className="btn" href={buildWhatsAppUrl(link)} target="_blank" rel="noopener noreferrer">
          WhatsApp
        </a>
        <a className="btn" href={buildLinkedInUrl(link)} target="_blank" rel="noopener noreferrer">
          LinkedIn
        </a>
      </div>
    </div>
  );
};
