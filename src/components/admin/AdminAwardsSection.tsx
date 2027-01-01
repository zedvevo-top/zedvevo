import React, { useEffect, useMemo, useState } from 'react';
import {
  Trophy,
  Plus,
  Trash2,
  Edit3,
  CheckCircle2,
  Upload,
  Award,
  Download,
  Crown,
  Save,
  RefreshCw,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import { AwardCategory, AwardNominee, AwardsCampaign } from '../../types';
import { syncAwardsLedgerApi, uploadDeviceFile } from '../../services/uploadService';
import { SmartImage } from '../SmartImage';
import { triggerPostSaveRefresh } from '../../utils/refreshHelper';

interface AdminAwardsSectionProps {
  onSuccess: (msg: string) => void;
  onError: (err: unknown, fallback: string) => void;
}

export const AdminAwardsSection: React.FC<AdminAwardsSectionProps> = ({ onSuccess, onError }) => {
  const {
    awardsCampaigns,
    awardCategories,
    awardNominees,
    awardSettings,
    awardRegistrations,
    awardVotes,
    awardTransactions,
    adminSaveAwardsCampaign,
    adminSetCampaignStatus,
    adminSetCampaignNominationsOpen,
    adminDeleteAwardsCampaign,
    adminSaveAwardCategory,
    adminDeleteAwardCategory,
    adminSaveAwardNominee,
    adminSetAwardNomineeStatus,
    adminAdjustAwardNomineeVotes,
    adminDeleteAwardNominee,
    adminAnnounceAwardWinners,
    adminSaveAwardSettings,
  } = useZedvevo();

  // Global Award Settings
  const [defaultNomFee, setDefaultNomFee] = useState(String(awardSettings.defaultNominationFeeZmw ?? 20));
  const [defaultVoteFee, setDefaultVoteFee] = useState(String(awardSettings.defaultVotePriceZmw ?? 5));
  const [allowFreeNomDefault, setAllowFreeNomDefault] = useState(Boolean(awardSettings.allowFreeNominationsDefault));
  const [allowFreeVoteDefault, setAllowFreeVoteDefault] = useState(Boolean(awardSettings.allowFreeVotingDefault));
  const [savingGlobal, setSavingGlobal] = useState(false);

  useEffect(() => {
    setDefaultNomFee(String(awardSettings.defaultNominationFeeZmw ?? 20));
    setDefaultVoteFee(String(awardSettings.defaultVotePriceZmw ?? 5));
    setAllowFreeNomDefault(Boolean(awardSettings.allowFreeNominationsDefault));
    setAllowFreeVoteDefault(Boolean(awardSettings.allowFreeVotingDefault));
  }, [awardSettings]);

  // Selected Campaign
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(awardsCampaigns[0]?.id || '');
  useEffect(() => {
    if (!selectedCampaignId && awardsCampaigns.length > 0) {
      setSelectedCampaignId(awardsCampaigns[0].id);
    }
  }, [awardsCampaigns, selectedCampaignId]);

  // Campaign Form State
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);
  const [campTitle, setCampTitle] = useState('');
  const [campDesc, setCampDesc] = useState('');
  const [campBannerUrl, setCampBannerUrl] = useState('');
  const [campStatus, setCampStatus] = useState<AwardsCampaign['status']>('active');
  const [campNomFee, setCampNomFee] = useState(String(awardSettings.defaultNominationFeeZmw ?? 20));
  const [campVoteFee, setCampVoteFee] = useState(String(awardSettings.defaultVotePriceZmw ?? 5));
  const [campFreeNom, setCampFreeNom] = useState(false);
  const [campFreeVote, setCampFreeVote] = useState(false);
  const [campNominationsOpen, setCampNominationsOpen] = useState(true);
  const [campSaving, setCampSaving] = useState(false);

  // Category Form State
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catSortOrder, setCatSortOrder] = useState('0');
  const [catFreeNom, setCatFreeNom] = useState(false);
  const [catFreeVote, setCatFreeVote] = useState(false);
  const [catNomFeeOverride, setCatNomFeeOverride] = useState('');
  const [catVotePriceOverride, setCatVotePriceOverride] = useState('');
  const [catSaving, setCatSaving] = useState(false);

  // Nominee Form State
  const [editingNomineeId, setEditingNomineeId] = useState<string | null>(null);
  const [nomCategoryId, setNomCategoryId] = useState('');
  const [nomName, setNomName] = useState('');
  const [nomLocation, setNomLocation] = useState('');
  const [nomBio, setNomBio] = useState('');
  const [nomPhotoUrl, setNomPhotoUrl] = useState('');
  const [nomVoteCount, setNomVoteCount] = useState('0');
  const [nomOriginalVoteCount, setNomOriginalVoteCount] = useState<number>(0);
  const [nomStatus, setNomStatus] = useState<AwardNominee['status']>('approved');
  const [nomIsWinner, setNomIsWinner] = useState(false);
  const [nomSaving, setNomSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [syncingLedger, setSyncingLedger] = useState(false);

  // Inline Vote Drafts Map
  const [voteDrafts, setVoteDrafts] = useState<Record<string, string>>({});
  const [savingVoteId, setSavingVoteId] = useState<string | null>(null);

  useEffect(() => {
    void syncAwardsLedgerApi().catch(() => {});
  }, []);

  const campaignCategories = useMemo(
    () =>
      awardCategories
        .filter((c) => !selectedCampaignId || c.campaignId === selectedCampaignId)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [awardCategories, selectedCampaignId]
  );

  useEffect(() => {
    if ((!nomCategoryId || !campaignCategories.some((c) => c.id === nomCategoryId)) && campaignCategories.length > 0) {
      setNomCategoryId(campaignCategories[0].id);
    }
  }, [campaignCategories, nomCategoryId]);

  const campaignNominees = useMemo(
    () =>
      awardNominees
        .filter((n) => !selectedCampaignId || n.campaignId === selectedCampaignId)
        .sort((a, b) => (b.voteCount ?? 0) - (a.voteCount ?? 0)),
    [awardNominees, selectedCampaignId]
  );

  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGlobal(true);
    try {
      await adminSaveAwardSettings({
        defaultNominationFeeZmw: Math.max(0, Number(defaultNomFee) || 0),
        defaultVotePriceZmw: Math.max(0, Number(defaultVoteFee) || 0),
        allowFreeNominationsDefault: allowFreeNomDefault,
        allowFreeVotingDefault: allowFreeVoteDefault,
      });
      onSuccess('Global Local Awards settings saved.');
      triggerPostSaveRefresh({ delayMs: 900 });
    } catch (err) {
      onError(err, 'Failed to save global awards settings.');
    } finally {
      setSavingGlobal(false);
    }
  };

  const resetCampaignForm = () => {
    setEditingCampaignId(null);
    setCampTitle('');
    setCampDesc('');
    setCampBannerUrl('');
    setCampStatus('active');
    setCampNomFee(String(awardSettings.defaultNominationFeeZmw ?? 20));
    setCampVoteFee(String(awardSettings.defaultVotePriceZmw ?? 5));
    setCampFreeNom(false);
    setCampFreeVote(false);
    setCampNominationsOpen(true);
  };

  const handleSaveCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campTitle.trim()) return;
    setCampSaving(true);
    try {
      const id = await adminSaveAwardsCampaign({
        id: editingCampaignId || undefined,
        title: campTitle.trim(),
        description: campDesc.trim(),
        bannerUrl: campBannerUrl.trim(),
        status: campStatus,
        nominationFeeZmw: Math.max(0, Number(campNomFee) || 0),
        votePriceZmw: Math.max(0, Number(campVoteFee) || 0),
        freeNominations: campFreeNom,
        freeVoting: campFreeVote,
        registrationEnabled: campNominationsOpen,
      });
      setSelectedCampaignId(id);
      resetCampaignForm();
      onSuccess(editingCampaignId ? 'Awards campaign updated.' : 'Awards campaign created.');
      triggerPostSaveRefresh({ delayMs: 900 });
    } catch (err) {
      onError(err, 'Failed to save awards campaign.');
    } finally {
      setCampSaving(false);
    }
  };

  const resetCategoryForm = () => {
    setEditingCategoryId(null);
    setCatName('');
    setCatDesc('');
    setCatSortOrder('0');
    setCatFreeNom(false);
    setCatFreeVote(false);
    setCatNomFeeOverride('');
    setCatVotePriceOverride('');
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampaignId || !catName.trim()) return;
    setCatSaving(true);
    try {
      await adminSaveAwardCategory({
        id: editingCategoryId || undefined,
        campaignId: selectedCampaignId,
        name: catName.trim(),
        description: catDesc.trim(),
        sortOrder: Math.max(0, Number(catSortOrder) || 0),
        freeNomination: catFreeNom,
        freeVoting: catFreeVote,
        nominationFeeZmw: catNomFeeOverride.trim() ? Number(catNomFeeOverride) : undefined,
        votePriceZmw: catVotePriceOverride.trim() ? Number(catVotePriceOverride) : undefined,
      });
      resetCategoryForm();
      onSuccess(editingCategoryId ? 'Award category updated.' : 'Award category added.');
      triggerPostSaveRefresh({ delayMs: 900 });
    } catch (err) {
      onError(err, 'Failed to save award category.');
    } finally {
      setCatSaving(false);
    }
  };

  const resetNomineeForm = () => {
    setEditingNomineeId(null);
    setNomName('');
    setNomLocation('');
    setNomBio('');
    setNomPhotoUrl('');
    setNomVoteCount('0');
    setNomOriginalVoteCount(0);
    setNomStatus('approved');
    setNomIsWinner(false);
  };

  const handleSaveNominee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampaignId || !nomCategoryId || !nomName.trim()) return;
    setNomSaving(true);
    try {
      const parsedVotes = Math.max(0, Math.round(Number(nomVoteCount) || 0));
      const shouldUpdateVotes = !editingNomineeId || parsedVotes !== nomOriginalVoteCount;
      await adminSaveAwardNominee({
        id: editingNomineeId || undefined,
        campaignId: selectedCampaignId,
        categoryId: nomCategoryId,
        name: nomName.trim(),
        location: nomLocation.trim(),
        bio: nomBio.trim(),
        photoUrl: nomPhotoUrl.trim(),
        ...(shouldUpdateVotes ? { voteCount: parsedVotes } : {}),
        status: nomStatus,
        isWinner: nomIsWinner,
      });
      resetNomineeForm();
      onSuccess(editingNomineeId ? 'Nominee updated in real time.' : 'Nominee added to campaign.');
      triggerPostSaveRefresh({ delayMs: 900 });
    } catch (err) {
      onError(err, 'Failed to save award nominee.');
    } finally {
      setNomSaving(false);
    }
  };

  const handleUploadImage = async (file: File, setter: (url: string) => void) => {
    setUploadingPhoto(true);
    try {
      const res = await uploadDeviceFile(file);
      setter(res.url);
      onSuccess('Image uploaded and ready.');
    } catch (err) {
      onError(err, 'Failed to upload image.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSyncLedger = async () => {
    setSyncingLedger(true);
    try {
      const res = await syncAwardsLedgerApi();
      if (res.syncedNominees > 0 || res.syncedVotes > 0) {
        onSuccess(`Synced ${res.syncedNominees} nominees and ${res.syncedVotes} vote entries to Supabase.`);
        triggerPostSaveRefresh({ delayMs: 700 });
      } else {
        onSuccess('All nominees and votes are already synced in real time.');
      }
    } catch (err) {
      onError(err, 'Failed to sync public awards ledger.');
    } finally {
      setSyncingLedger(false);
    }
  };

  const handleAdjustVotesDirect = async (nom: AwardNominee, nextCount: number) => {
    const clean = Math.max(0, Math.round(nextCount));
    setSavingVoteId(nom.id);
    try {
      await adminAdjustAwardNomineeVotes(nom.id, clean);
      setVoteDrafts((prev) => ({ ...prev, [nom.id]: String(clean) }));
      onSuccess(`Updated votes for "${nom.name}" to ${clean.toLocaleString()} in real time.`);
    } catch (err) {
      onError(err, 'Failed to adjust nominee vote count.');
    } finally {
      setSavingVoteId(null);
    }
  };

  const exportAwardCsv = () => {
    const rows = [
      ['Nominee', 'Category', 'Votes', 'Status', 'Winner', 'Location'].join(','),
      ...campaignNominees.map((n) => {
        const cat = awardCategories.find((c) => c.id === n.categoryId)?.name || n.categoryId;
        return [
          JSON.stringify(n.name),
          JSON.stringify(cat),
          String(n.voteCount || 0),
          n.status,
          n.isWinner ? 'Yes' : 'No',
          JSON.stringify(n.location || ''),
        ].join(',');
      }),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zedvevo-awards-nominees-${Date.now()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Global Award Pricing & Defaults */}
      <form onSubmit={handleSaveGlobalSettings} className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
              <Trophy className="w-5 h-5 text-[#C8F900]" /> Global Local Awards Settings
            </h3>
            <p className="text-xs text-zinc-400">
              Configure default nomination &amp; vote pricing and free campaign defaults in real time.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingGlobal}
            className="bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] font-extrabold px-5 py-2.5 rounded-full text-xs"
          >
            {savingGlobal ? 'Saving...' : 'Save Global Settings'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-white mb-1">Default Nomination Fee (ZMW)</label>
            <input
              type="number"
              min={0}
              value={defaultNomFee}
              onChange={(e) => setDefaultNomFee(e.target.value)}
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-white mb-1">Default Vote Price (ZMW)</label>
            <input
              type="number"
              min={0}
              value={defaultVoteFee}
              onChange={(e) => setDefaultVoteFee(e.target.value)}
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <label className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white cursor-pointer">
            <input
              type="checkbox"
              checked={allowFreeNomDefault}
              onChange={(e) => setAllowFreeNomDefault(e.target.checked)}
              className="accent-[#C8F900]"
            />
            Free Nominations Default
          </label>
          <label className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white cursor-pointer">
            <input
              type="checkbox"
              checked={allowFreeVoteDefault}
              onChange={(e) => setAllowFreeVoteDefault(e.target.checked)}
              className="accent-[#C8F900]"
            />
            Free Voting Default
          </label>
        </div>
      </form>

      {/* Campaigns Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleSaveCampaign} className="ios-card p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-display font-extrabold text-base text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-[#C8F900]" />
              {editingCampaignId ? 'Edit Awards Campaign' : 'Create Awards Campaign'}
            </h4>
            {editingCampaignId && (
              <button type="button" onClick={resetCampaignForm} className="text-xs font-bold text-[#C8F900] hover:underline">
                Cancel Edit
              </button>
            )}
          </div>
          <input
            type="text"
            required
            value={campTitle}
            onChange={(e) => setCampTitle(e.target.value)}
            placeholder="Campaign Title (e.g. Lusaka Music Awards 2026)"
            className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
          />
          <textarea
            rows={2}
            value={campDesc}
            onChange={(e) => setCampDesc(e.target.value)}
            placeholder="Campaign description..."
            className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
          />
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={campBannerUrl}
              onChange={(e) => setCampBannerUrl(e.target.value)}
              placeholder="Banner Image URL (or upload)"
              className="flex-1 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
            <label className="px-3 py-2 rounded-xl bg-[#151520] hover:bg-white/10 border border-white/15 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1 shrink-0">
              <Upload className="w-3.5 h-3.5 text-[#C8F900]" /> Upload
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadImage(f, setCampBannerUrl);
                }}
              />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Status</label>
              <select
                value={campStatus}
                onChange={(e) => setCampStatus(e.target.value as AwardsCampaign['status'])}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-2.5 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
              >
                <option value="active" className="bg-[#151520] text-white">Active</option>
                <option value="draft" className="bg-[#151520] text-white">Draft</option>
                <option value="paused" className="bg-[#151520] text-white">Paused</option>
                <option value="closed" className="bg-[#151520] text-white">Closed</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Nomination (ZMW)</label>
              <input
                type="number"
                min={0}
                value={campNomFee}
                onChange={(e) => setCampNomFee(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-2.5 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Vote Price (ZMW)</label>
              <input
                type="number"
                min={0}
                value={campVoteFee}
                onChange={(e) => setCampVoteFee(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-2.5 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-4 text-xs font-bold text-white">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={campNominationsOpen} onChange={(e) => setCampNominationsOpen(e.target.checked)} className="accent-[#C8F900]" />
              Accept Nominations
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={campFreeNom} onChange={(e) => setCampFreeNom(e.target.checked)} className="accent-[#C8F900]" />
              Free Nominations
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={campFreeVote} onChange={(e) => setCampFreeVote(e.target.checked)} className="accent-[#C8F900]" />
              Free Voting
            </label>
          </div>
          <button
            type="submit"
            disabled={campSaving}
            className="w-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] font-extrabold py-2.5 rounded-full text-xs"
          >
            {campSaving ? 'Saving Campaign...' : editingCampaignId ? 'Update Campaign' : 'Create Awards Campaign'}
          </button>
        </form>

        <div className="ios-card p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-display font-extrabold text-base text-white">
              Active &amp; Draft Campaigns ({awardsCampaigns.length})
            </h4>
            {selectedCampaignId && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await adminAnnounceAwardWinners(selectedCampaignId);
                    onSuccess('Winners published for selected campaign.');
                  } catch (err) {
                    onError(err, 'Failed to publish award winners.');
                  }
                }}
                className="px-3.5 py-1.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold inline-flex items-center gap-1"
              >
                <Crown className="w-3.5 h-3.5" /> Publish Winners
              </button>
            )}
          </div>

          <div className="divide-y divide-white/10 max-h-72 overflow-y-auto">
            {awardsCampaigns.length === 0 ? (
              <p className="text-xs text-zinc-400 py-4">No awards campaigns yet. Create one on the left.</p>
            ) : (
              awardsCampaigns.map((c) => (
                <div
                  key={c.id}
                  className={`py-3 flex items-center justify-between gap-2 px-2 rounded-xl transition-colors ${
                    selectedCampaignId === c.id ? 'bg-[#C8F900]/10 border border-[#C8F900]/30' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCampaignId(c.id)}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-xs font-bold text-white truncate">{c.title}</p>
                    <p className="text-[11px] text-zinc-400 tabular-nums">
                      {c.status === 'active' ? 'Votes Open' : c.status === 'paused' ? 'Votes Paused' : 'Votes Closed'} · {c.registrationEnabled === false ? 'Nominations Closed' : 'Nominations Open'} · {(c.totalVotes || 0).toLocaleString()} votes
                    </p>
                  </button>
                  <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        const nextStatus: AwardsCampaign['status'] = c.status === 'active' ? 'closed' : 'active';
                        try {
                          await adminSetCampaignStatus(c.id, nextStatus);
                          onSuccess(nextStatus === 'closed' ? `Votes closed for "${c.title}".` : `Votes reopened for "${c.title}".`);
                        } catch (err) {
                          onError(err, 'Failed to toggle voting.');
                        }
                      }}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
                        c.status === 'active'
                          ? 'bg-rose-500/15 text-rose-200 border-rose-400/35 hover:bg-rose-500/25'
                          : 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35 hover:bg-emerald-500/25'
                      }`}
                    >
                      {c.status === 'active' ? 'Close Votes' : 'Open Votes'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const nextOpen = c.registrationEnabled === false;
                        try {
                          await adminSetCampaignNominationsOpen(c.id, nextOpen);
                          onSuccess(nextOpen ? `Nominations opened for "${c.title}".` : `Nominations closed for "${c.title}".`);
                        } catch (err) {
                          onError(err, 'Failed to toggle nominations.');
                        }
                      }}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
                        c.registrationEnabled === false
                          ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35 hover:bg-emerald-500/25'
                          : 'bg-amber-500/15 text-amber-200 border-amber-400/35 hover:bg-amber-500/25'
                      }`}
                    >
                      {c.registrationEnabled === false ? 'Open Nominations' : 'Close Nominations'}
                    </button>
                    <select
                      value={c.status}
                      onChange={async (e) => {
                        try {
                          await adminSetCampaignStatus(c.id, e.target.value as AwardsCampaign['status']);
                          onSuccess(`Campaign status changed to ${e.target.value}.`);
                        } catch (err) {
                          onError(err, 'Failed to change campaign status.');
                        }
                      }}
                      className="bg-[#151520] border border-white/15 rounded-lg px-2 py-1 text-[10px] font-bold text-white"
                    >
                      <option value="active" className="bg-[#151520] text-white">Active</option>
                      <option value="draft" className="bg-[#151520] text-white">Draft</option>
                      <option value="paused" className="bg-[#151520] text-white">Paused</option>
                      <option value="closed" className="bg-[#151520] text-white">Closed</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCampaignId(c.id);
                        setCampTitle(c.title);
                        setCampDesc(c.description || '');
                        setCampBannerUrl(c.bannerUrl || '');
                        setCampStatus(c.status);
                        setCampNomFee(String(c.nominationFeeZmw ?? 20));
                        setCampVoteFee(String(c.votePriceZmw ?? 5));
                        setCampFreeNom(Boolean(c.freeNominations));
                        setCampFreeVote(Boolean(c.freeVoting));
                        setCampNominationsOpen(c.registrationEnabled !== false);
                      }}
                      className="p-1.5 text-zinc-400 hover:text-[#C8F900]"
                      title="Edit Campaign"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminDeleteAwardsCampaign(c.id);
                          onSuccess(`Deleted campaign "${c.title}".`);
                        } catch (err) {
                          onError(err, 'Failed to delete campaign.');
                        }
                      }}
                      className="p-1.5 text-zinc-400 hover:text-rose-400"
                      title="Delete Campaign"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Category & Nominee Forms */}
      {selectedCampaignId && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Categories CRUD */}
          <div className="ios-card p-6 space-y-4">
            <form onSubmit={handleSaveCategory} className="space-y-3 border-b border-white/10 pb-4">
              <div className="flex items-center justify-between">
                <h4 className="font-display font-extrabold text-sm text-white">
                  {editingCategoryId ? 'Edit Category' : 'Add Award Category'}
                </h4>
                {editingCategoryId && (
                  <button type="button" onClick={resetCategoryForm} className="text-xs font-bold text-[#C8F900] hover:underline">
                    Cancel
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Category Name (e.g. Best Hip Hop Artist)"
                  className="col-span-2 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <input
                  type="number"
                  min={0}
                  value={catSortOrder}
                  onChange={(e) => setCatSortOrder(e.target.value)}
                  placeholder="Order"
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <input
                type="text"
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Category criteria / description (optional)"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  value={catNomFeeOverride}
                  onChange={(e) => setCatNomFeeOverride(e.target.value)}
                  placeholder="Nom Fee Override (ZMW)"
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <input
                  type="number"
                  min={0}
                  value={catVotePriceOverride}
                  onChange={(e) => setCatVotePriceOverride(e.target.value)}
                  placeholder="Vote Price Override (ZMW)"
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-3 text-xs font-bold text-white">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={catFreeNom} onChange={(e) => setCatFreeNom(e.target.checked)} className="accent-[#C8F900]" />
                    Free Nom
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={catFreeVote} onChange={(e) => setCatFreeVote(e.target.checked)} className="accent-[#C8F900]" />
                    Free Vote
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={catSaving}
                  className="px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> {catSaving ? 'Saving...' : editingCategoryId ? 'Update' : 'Add Category'}
                </button>
              </div>
            </form>

            <div className="divide-y divide-white/10 max-h-60 overflow-y-auto">
              {campaignCategories.map((cat) => (
                <div key={cat.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-white truncate">{cat.name}</p>
                    <p className="text-[11px] text-zinc-400 tabular-nums">
                      Order #{cat.sortOrder ?? 0} · {(cat.totalVotes || 0).toLocaleString()} votes
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCategoryId(cat.id);
                        setCatName(cat.name);
                        setCatDesc(cat.description || '');
                        setCatSortOrder(String(cat.sortOrder ?? 0));
                        setCatFreeNom(Boolean(cat.freeNomination));
                        setCatFreeVote(Boolean(cat.freeVoting));
                        setCatNomFeeOverride(cat.nominationFeeZmw !== undefined ? String(cat.nominationFeeZmw) : '');
                        setCatVotePriceOverride(cat.votePriceZmw !== undefined ? String(cat.votePriceZmw) : '');
                      }}
                      className="p-1.5 text-zinc-400 hover:text-[#C8F900]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminDeleteAwardCategory(cat.id);
                          onSuccess(`Deleted category "${cat.name}".`);
                        } catch (err) {
                          onError(err, 'Failed to delete category.');
                        }
                      }}
                      className="p-1.5 text-zinc-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Add / Edit Nominee */}
          <form onSubmit={handleSaveNominee} className="ios-card p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-display font-extrabold text-sm text-white">
                {editingNomineeId ? 'Edit Nominee' : 'Add Award Nominee'}
              </h4>
              {editingNomineeId && (
                <button type="button" onClick={resetNomineeForm} className="text-xs font-bold text-[#C8F900] hover:underline">
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                required
                value={nomCategoryId}
                onChange={(e) => setNomCategoryId(e.target.value)}
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
              >
                {campaignCategories.length === 0 ? (
                  <option value="" className="bg-[#151520] text-white">Create a category first</option>
                ) : (
                  campaignCategories.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#151520] text-white">
                      {c.name}
                    </option>
                  ))
                )}
              </select>
              <input
                type="text"
                required
                value={nomName}
                onChange={(e) => setNomName(e.target.value)}
                placeholder="Nominee Name / Song"
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={nomLocation}
                onChange={(e) => setNomLocation(e.target.value)}
                placeholder="City (e.g. Lusaka)"
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <input
                type="number"
                min={0}
                value={nomVoteCount}
                onChange={(e) => setNomVoteCount(e.target.value)}
                placeholder="Initial Votes"
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
              />
              <select
                value={nomStatus}
                onChange={(e) => setNomStatus(e.target.value as AwardNominee['status'])}
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
              >
                <option value="approved" className="bg-[#151520] text-white">Approved</option>
                <option value="pending_review" className="bg-[#151520] text-white">Pending Review</option>
                <option value="rejected" className="bg-[#151520] text-white">Rejected</option>
                <option value="suspended" className="bg-[#151520] text-white">Suspended</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-[#151520] border border-white/15">
              {nomPhotoUrl && (
                <SmartImage
                  src={nomPhotoUrl}
                  alt={nomName || 'Nominee photo'}
                  fallbackType="avatar"
                  fallbackLabel={nomName}
                  className="w-12 h-12 rounded-xl object-cover border border-white/15 shrink-0"
                />
              )}
              <div className="flex-1 min-w-[160px]">
                <p className="text-xs font-bold text-white">Nominee Photo</p>
                <p className="text-[11px] text-zinc-400">
                  {nomPhotoUrl ? 'Photo uploaded and ready.' : 'Upload JPG, PNG, or WEBP portrait from your device.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="px-3 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" /> {uploadingPhoto ? 'Uploading...' : nomPhotoUrl ? 'Change Photo' : 'Upload Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const inputEl = e.currentTarget;
                      const f = e.target.files?.[0];
                      window.setTimeout(() => { try { inputEl.value = ''; } catch {} }, 0);
                      if (f) void handleUploadImage(f, setNomPhotoUrl);
                    }}
                  />
                </label>
                {nomPhotoUrl && (
                  <button
                    type="button"
                    onClick={() => setNomPhotoUrl('')}
                    className="px-2.5 py-2 rounded-full bg-[#0B0B12] hover:bg-rose-500/15 text-zinc-300 hover:text-rose-200 text-xs font-bold border border-white/15"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <textarea
              rows={2}
              value={nomBio}
              onChange={(e) => setNomBio(e.target.value)}
              placeholder="Nominee bio or song highlights..."
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />

            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-bold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={nomIsWinner}
                  onChange={(e) => setNomIsWinner(e.target.checked)}
                  className="accent-[#C8F900]"
                />
                Mark as Winner
              </label>
              <button
                type="submit"
                disabled={nomSaving || campaignCategories.length === 0}
                className="bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] font-extrabold px-5 py-2.5 rounded-full text-xs"
              >
                {nomSaving ? 'Saving...' : editingNomineeId ? 'Save Nominee' : 'Add Nominee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Nominees Real-Time Vote Editor & Moderation Table */}
      <div className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-display font-extrabold text-base text-white">
              Nominees &amp; Real-Time Vote Editor ({campaignNominees.length})
            </h4>
            <p className="text-xs text-zinc-400">
              Adjust votes live (+1 / +10 / direct count), approve or suspend nominees, and sync totals in Supabase.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncingLedger}
              onClick={() => void handleSyncLedger()}
              className="px-3.5 py-2 rounded-full bg-[#151520] hover:bg-white/10 border border-white/15 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${syncingLedger ? 'animate-spin' : ''}`} />
              {syncingLedger ? 'Syncing...' : 'Sync Pending'}
            </button>
            <button
              type="button"
              onClick={exportAwardCsv}
              className="px-3.5 py-2 rounded-full bg-[#151520] hover:bg-white/10 border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#C8F900]" /> Export CSV
            </button>
          </div>
        </div>

        <div className="divide-y divide-white/10 max-h-[520px] overflow-y-auto">
          {campaignNominees.length === 0 ? (
            <p className="text-xs text-zinc-400 py-6 text-center">No nominees in this campaign yet.</p>
          ) : (
            campaignNominees.map((nom) => {
              const catName = awardCategories.find((c) => c.id === nom.categoryId)?.name || 'Category';
              const draftVal = voteDrafts[nom.id] ?? String(nom.voteCount ?? 0);
              const currentVotes = nom.voteCount ?? 0;
              return (
                <div key={nom.id} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <SmartImage
                      src={nom.photoUrl}
                      alt={nom.name}
                      fallbackType="avatar"
                      fallbackLabel={nom.name}
                      className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white/15"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-white truncate flex items-center gap-1.5">
                        <span>{nom.name}</span>
                        {nom.isWinner && <Crown className="w-3.5 h-3.5 text-[#C8F900] shrink-0" />}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate tabular-nums">
                        {catName} · Status: {nom.status} · Current Votes: {currentVotes.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={savingVoteId === nom.id}
                      onClick={() => void handleAdjustVotesDirect(nom, Math.max(0, currentVotes - 1))}
                      className="px-2 py-1 rounded-lg bg-[#151520] border border-white/15 text-xs font-bold text-white hover:bg-white/10"
                    >
                      -1
                    </button>
                    <input
                      type="number"
                      min={0}
                      value={draftVal}
                      onChange={(e) => setVoteDrafts((prev) => ({ ...prev, [nom.id]: e.target.value }))}
                      className="w-20 bg-[#151520] border border-white/15 rounded-lg px-2 py-1 text-xs font-bold text-center text-white tabular-nums focus:outline-none focus:border-[#C8F900]"
                    />
                    <button
                      type="button"
                      disabled={savingVoteId === nom.id}
                      onClick={() => void handleAdjustVotesDirect(nom, Number(draftVal) || 0)}
                      className="px-2.5 py-1 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold inline-flex items-center gap-1"
                    >
                      <Save className="w-3 h-3" /> Save
                    </button>
                    <button
                      type="button"
                      disabled={savingVoteId === nom.id}
                      onClick={() => void handleAdjustVotesDirect(nom, currentVotes + 1)}
                      className="px-2 py-1 rounded-lg bg-[#151520] border border-white/15 text-xs font-bold text-white hover:bg-white/10"
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      disabled={savingVoteId === nom.id}
                      onClick={() => void handleAdjustVotesDirect(nom, currentVotes + 10)}
                      className="px-2 py-1 rounded-lg bg-[#151520] border border-white/15 text-xs font-bold text-white hover:bg-white/10"
                    >
                      +10
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const nextStatus = nom.status === 'approved' ? 'suspended' : 'approved';
                          await adminSetAwardNomineeStatus(nom.id, nextStatus);
                          onSuccess(`Nominee "${nom.name}" marked as ${nextStatus}.`);
                        } catch (err) {
                          onError(err, 'Failed to update nominee status.');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                        nom.status === 'approved'
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                          : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                      }`}
                    >
                      {nom.status === 'approved' ? 'Approved' : nom.status}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingNomineeId(nom.id);
                        setNomCategoryId(nom.categoryId);
                        setNomName(nom.name);
                        setNomLocation(nom.location || '');
                        setNomBio(nom.bio || '');
                        setNomPhotoUrl(nom.photoUrl || '');
                        const curVotes = nom.voteCount ?? 0;
                        setNomVoteCount(String(curVotes));
                        setNomOriginalVoteCount(curVotes);
                        setNomStatus(nom.status);
                        setNomIsWinner(Boolean(nom.isWinner));
                      }}
                      className="p-1.5 text-zinc-400 hover:text-[#C8F900]"
                      title="Edit Nominee"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminDeleteAwardNominee(nom.id);
                          onSuccess(`Deleted nominee "${nom.name}".`);
                        } catch (err) {
                          onError(err, 'Failed to delete nominee.');
                        }
                      }}
                      className="p-1.5 text-zinc-400 hover:text-rose-400"
                      title="Delete Nominee"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Live Registrations, Votes & Transactions Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="ios-card p-5 space-y-2">
          <h5 className="text-xs font-extrabold text-white">
            Recent Nominations ({awardRegistrations.length})
          </h5>
          <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
            {awardRegistrations.slice(0, 12).map((r) => (
              <div key={r.id} className="flex justify-between gap-2 py-1 border-b border-white/10 last:border-0">
                <span className="font-semibold text-white truncate">{r.fullName}</span>
                <span className="text-[#C8F900] font-bold shrink-0 tabular-nums">K{r.amount}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="ios-card p-5 space-y-2">
          <h5 className="text-xs font-extrabold text-white">
            Recent Votes ({awardVotes.length})
          </h5>
          <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
            {awardVotes.slice(0, 12).map((v) => (
              <div key={v.id} className="flex justify-between gap-2 py-1 border-b border-white/10 last:border-0">
                <span className="font-semibold text-white truncate">{v.nomineeName || v.nomineeId}</span>
                <span className="text-zinc-400 shrink-0 tabular-nums">+{v.voteQuantity}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="ios-card p-5 space-y-2">
          <h5 className="text-xs font-extrabold text-white">
            Award Transactions ({awardTransactions.length})
          </h5>
          <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
            {awardTransactions.slice(0, 12).map((tx) => (
              <div key={tx.id} className="flex justify-between gap-2 py-1 border-b border-white/10 last:border-0">
                <span className="font-semibold text-white truncate">{tx.paymentReference}</span>
                <span className="inline-flex items-center gap-1 font-bold text-emerald-300 shrink-0">
                  <CheckCircle2 className="w-3 h-3" /> {tx.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
