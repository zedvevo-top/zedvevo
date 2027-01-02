import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CreditCard,
  Disc3,
  ExternalLink,
  ImagePlus,
  Music2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import type { MobileMoneyNetwork } from '../../types';
import { readMediaDuration, uploadDeviceFile } from '../../services/uploadService';
import {
  adminPublishAlbumFreeApi,
  checkAlbumPaymentStatusApi,
  fetchMyAlbumsStudioApi,
  initiateAlbumPaymentApi,
  updateAlbumApi,
  type AlbumReleaseType,
  type AlbumTrackInput,
} from '../../services/albumService';
import { MobileMoneyPhoneInput } from '../MobileMoneyPhoneInput';
import { ZAMBIA_COUNTRY, ensureCountryCode } from '../../utils/africanCountries';

const GENRES = ['Afrobeats', 'Zed Hip-Hop', 'Kalindula', 'Amapiano', 'Gospel', 'R&B', 'Dancehall', 'Reggae', 'Pop', 'Traditional', 'Other'];
const NETWORKS: MobileMoneyNetwork[] = ['MTN Mobile Money', 'Airtel Money', 'Zamtel Money'];

export const AlbumStudioPanel: React.FC = () => {
  const { firebaseUser, currentProfile, isAdmin, adminSettings } = useZedvevo();
  const [serverAlbumFeeZmw, setServerAlbumFeeZmw] = useState<number | null>(null);
  const albumFeeZmw = isAdmin
    ? 0
    : serverAlbumFeeZmw !== null
      ? serverAlbumFeeZmw
      : adminSettings.requireUploadFee === false
        ? 0
        : Number.isFinite(Number(adminSettings.albumPublishFeeZmw)) && Number(adminSettings.albumPublishFeeZmw) >= 0
          ? Number(adminSettings.albumPublishFeeZmw)
          : 75;
  const [title, setTitle] = useState('');
  const [albumType, setAlbumType] = useState<AlbumReleaseType>('Full Album');
  const [genre, setGenre] = useState(currentProfile?.genre || 'Afrobeats');
  const [releaseDate, setReleaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [featuredArtists, setFeaturedArtists] = useState('');
  const [producerCredits, setProducerCredits] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [coverUploading, setCoverUploading] = useState(false);

  const [tracks, setTracks] = useState<AlbumTrackInput[]>([
    { id: `tmp_${Date.now()}_1`, trackNumber: 1, title: '', audioUrl: '', duration: '0:00', durationSec: 0, featuredArtists: '', producerCredits: '' },
  ]);
  const [uploadingTrackIdx, setUploadingTrackIdx] = useState<number | null>(null);

  // Payment state (Artists pay configured album fee ONCE per album; Admins bypass FREE K0)
  const [payMode, setPayMode] = useState<'mobile_money' | 'card'>('mobile_money');
  const [network, setNetwork] = useState<MobileMoneyNetwork>('MTN Mobile Money');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phase, setPhase] = useState<'form' | 'submitting' | 'polling' | 'published' | 'failed'>('form');
  const [paymentRef, setPaymentRef] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Saved albums
  const [myAlbums, setMyAlbums] = useState<Array<Record<string, unknown>>>([]);
  const [editingAlbumId, setEditingAlbumId] = useState('');
  const pollRef = useRef<number | null>(null);

  const loadMyAlbums = useCallback(async () => {
    if (!firebaseUser?.uid) return;
    try {
      const data = await fetchMyAlbumsStudioApi();
      setMyAlbums(data.albums || []);
      if (typeof data.albumFeeZmw === 'number' && Number.isFinite(data.albumFeeZmw)) {
        setServerAlbumFeeZmw(data.albumFeeZmw);
      }
    } catch {
      // Optional
    }
  }, [firebaseUser?.uid]);

  useEffect(() => {
    void loadMyAlbums();
    const qs = new URLSearchParams(window.location.search);
    const refParam = qs.get('albumRef');
    if (refParam) {
      setPaymentRef(refParam);
      setPhase('polling');
      setStatusMsg('Verifying your album payment with Lipila...');
    }
  }, [loadMyAlbums]);

  useEffect(() => {
    if (phase !== 'polling' || !paymentRef) return;
    const poll = async () => {
      try {
        const res = await checkAlbumPaymentStatusApi(paymentRef);
        if (res.verified && res.status === 'paid') {
          if (pollRef.current) window.clearInterval(pollRef.current);
          setPhase('published');
          setStatusMsg('Payment verified! Your album and all tracks are now live on Zedvevo.');
          await loadMyAlbums();
        } else if (res.status !== 'pending') {
          if (pollRef.current) window.clearInterval(pollRef.current);
          setPhase('failed');
          setStatusMsg(res.failureReason || `Payment ${res.status}. Album was not published.`);
        }
      } catch {
        // Keep polling gracefully
      }
    };
    void poll();
    pollRef.current = window.setInterval(() => void poll(), 3500);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [phase, paymentRef, loadMyAlbums]);

  const handleCoverUpload = async (file: File) => {
    setCoverUploading(true);
    try {
      const res = await uploadDeviceFile(file);
      if (res.url) setCoverUrl(res.url);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Cover upload failed.');
    } finally {
      setCoverUploading(false);
    }
  };

  const handleTrackAudioUpload = async (idx: number, file: File) => {
    setUploadingTrackIdx(idx);
    try {
      const dur = await readMediaDuration(file, 'audio').catch(() => ({ formatted: '0:00', seconds: 0 }));
      const uploaded = await uploadDeviceFile(file);
      setTracks((prev) =>
        prev.map((tr, i) =>
          i === idx
            ? {
                ...tr,
                title: tr.title.trim() || file.name.replace(/\.[^.]+$/, ''),
                audioUrl: uploaded.url,
                duration: dur.formatted || '0:00',
                durationSec: Number(dur.seconds || 0),
              }
            : tr
        )
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Audio upload failed.');
    } finally {
      setUploadingTrackIdx(null);
    }
  };

  const moveTrack = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= tracks.length) return;
    const copy = [...tracks];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setTracks(copy.map((t, i) => ({ ...t, trackNumber: i + 1 })));
  };

  const resetForm = () => {
    setEditingAlbumId('');
    setTitle('');
    setDescription('');
    setFeaturedArtists('');
    setProducerCredits('');
    setCoverUrl('');
    setTracks([{ id: `tmp_${Date.now()}_1`, trackNumber: 1, title: '', audioUrl: '', duration: '0:00', durationSec: 0, featuredArtists: '', producerCredits: '' }]);
    setPhase('form');
    setCheckoutUrl('');
    setPaymentRef('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    const validTracks = tracks.filter((t) => t.title.trim() && t.audioUrl.trim()).map((t, i) => ({ ...t, trackNumber: i + 1 }));
    if (!title.trim() || !coverUrl.trim() || validTracks.length === 0) {
      setStatusMsg('Provide an album title, cover artwork, and at least one uploaded track.');
      return;
    }

    // Editing an existing album (no extra fee)
    if (editingAlbumId) {
      setPhase('submitting');
      try {
        await updateAlbumApi(editingAlbumId, {
          title: title.trim(),
          albumType,
          genre,
          releaseDate,
          description: description.trim(),
          featuredArtists: featuredArtists.trim(),
          producerCredits: producerCredits.trim(),
          coverUrl,
          tracks: validTracks,
        });
        setPhase('published');
        setStatusMsg('Album updated successfully!');
        await loadMyAlbums();
      } catch (err) {
        setPhase('failed');
        setStatusMsg(err instanceof Error ? err.message : 'Failed to update album.');
      }
      return;
    }

    // Administrators publish FREE (K0 bypass)
    if (isAdmin) {
      setPhase('submitting');
      try {
        await adminPublishAlbumFreeApi({
          title: title.trim(),
          coverUrl,
          description: description.trim(),
          genre,
          releaseDate,
          albumType,
          artistName: currentProfile?.displayName || 'Zedvevo Admin',
          featuredArtists: featuredArtists.trim(),
          producerCredits: producerCredits.trim(),
          tracks: validTracks,
        });
        setPhase('published');
        setStatusMsg('Album published FREE (K0 Administrator bypass)!');
        await loadMyAlbums();
      } catch (err) {
        setPhase('failed');
        setStatusMsg(err instanceof Error ? err.message : 'Failed to publish album.');
      }
      return;
    }

    // Artists pay configured fee ONCE per album via Lipila (unless fee is set to K0)
    if (albumFeeZmw > 0 && payMode === 'mobile_money' && !phoneNumber.trim()) {
      setStatusMsg(`Enter your MTN, Airtel, or Zamtel Mobile Money number to pay K${albumFeeZmw}.`);
      return;
    }
    setPhase('submitting');
    try {
      const res = await initiateAlbumPaymentApi({
        title: title.trim(),
        coverUrl,
        description: description.trim(),
        genre,
        releaseDate,
        albumType,
        artistName: currentProfile?.displayName || 'Artist',
        featuredArtists: featuredArtists.trim(),
        producerCredits: producerCredits.trim(),
        tracks: validTracks,
        paymentMode: payMode,
        method: network,
        phoneNumber: phoneNumber.trim()
          ? ensureCountryCode(phoneNumber, ZAMBIA_COUNTRY).formatted
          : '',
        customerEmail: firebaseUser?.email || currentProfile?.contactEmail || undefined,
        customerName: currentProfile?.displayName || undefined,
      });
      if (res.adminBypass) {
        setPhase('form');
        setStatusMsg('Administrator accounts bypass payment.');
        return;
      }
      if (res.freePublish) {
        setPhase('published');
        setStatusMsg(res.message || 'Your album and all tracks have been published FREE!');
        await loadMyAlbums();
        return;
      }
      setPaymentRef(res.paymentReference || '');
      setCheckoutUrl(res.checkoutUrl || '');
      setStatusMsg(res.message || `Confirm your K${res.amount || albumFeeZmw} payment to publish this album.`);
      setPhase('polling');
    } catch (err) {
      setPhase('failed');
      setStatusMsg(err instanceof Error ? err.message : 'Could not initiate album payment.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Pricing Banner */}
      <div className="rounded-3xl zed-discover-gradient border border-white/15 text-white p-6 flex flex-wrap items-center justify-between gap-4 shadow-lg">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-[#C8F900] flex items-center gap-1.5">
            <Disc3 className="w-3.5 h-3.5" /> Full Album &amp; EP Release Studio
          </p>
          <h3 className="font-display text-2xl font-extrabold mt-1 text-white">
            {editingAlbumId ? 'Edit Album' : 'Upload Album or EP'}
          </h3>
          <p className="text-xs text-zinc-200/90 mt-1">
            {isAdmin
              ? 'Administrator Account — FREE (K0) album publishing enabled automatically.'
              : albumFeeZmw <= 0
                ? 'Album publishing is currently FREE (K0). Unlimited tracks included, plus public album page & Google SEO.'
                : `One flat fee of K${albumFeeZmw} ZMW per album (NOT per track). Unlimited tracks included, plus public album page & Google SEO.`}
          </p>
        </div>
        <span className={`px-4 py-2 rounded-full text-sm font-extrabold ${isAdmin || albumFeeZmw <= 0 ? 'bg-[#C8F900] text-[#05050A]' : 'bg-[#05050A]/45 text-white border border-white/25'}`}>
          {isAdmin ? 'FREE (K0 Admin)' : albumFeeZmw <= 0 ? 'FREE (K0)' : `K${albumFeeZmw} ONCE`}
        </span>
      </div>

      {phase === 'polling' && (
        <div className="ios-card p-6 text-center space-y-3">
          <RefreshCw className="w-8 h-8 text-[#C8F900] animate-spin mx-auto" />
          <h4 className="font-bold text-base text-white">Waiting for K{albumFeeZmw} Lipila Confirmation</h4>
          <p className="text-xs text-zinc-400">{statusMsg}</p>
          {checkoutUrl && (
            <a
              href={checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold"
            >
              <CreditCard className="w-4 h-4" /> Complete Card Checkout <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <div className="flex justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={async () => {
                const res = await checkAlbumPaymentStatusApi(paymentRef);
                if (res.verified) {
                  setPhase('published');
                  setStatusMsg('Album published!');
                  await loadMyAlbums();
                } else {
                  setStatusMsg(res.failureReason || res.message || `Status: ${res.status}`);
                }
              }}
              className="px-4 py-2 rounded-full bg-[#151520] hover:bg-[#1E1E2E] border border-white/15 text-white text-xs font-bold"
            >
              Verify Payment Now
            </button>
          </div>
        </div>
      )}

      {phase === 'published' && (
        <div className="ios-card p-6 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 text-[#C8F900] mx-auto" />
          <h4 className="font-extrabold text-lg text-white">{statusMsg}</h4>
          <button type="button" onClick={resetForm} className="px-5 py-2.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold">
            Upload Another Album
          </button>
        </div>
      )}

      {phase === 'failed' && (
        <div className="ios-card p-5 space-y-3 border border-rose-400/35 bg-rose-500/15">
          <div className="flex items-center gap-2 text-rose-200 font-bold text-sm">
            <XCircle className="w-5 h-5" /> {statusMsg || 'Album submission failed.'}
          </div>
          <button type="button" onClick={() => setPhase('form')} className="px-4 py-2 rounded-full bg-[#C8F900] text-[#05050A] text-xs font-extrabold">
            Back to Form
          </button>
        </div>
      )}

      {(phase === 'form' || phase === 'submitting') && (
        <form onSubmit={handleSubmit} className="ios-card p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Cover Artwork */}
            <label className="aspect-square rounded-2xl border-2 border-dashed border-white/15 bg-[#151520] hover:border-[#C8F900] flex flex-col items-center justify-center cursor-pointer overflow-hidden relative transition-colors">
              {coverUrl ? (
                <img src={coverUrl} alt="Album cover" className="w-full h-full object-cover" />
              ) : (
                <div className="text-center p-4 space-y-1.5 text-zinc-400">
                  <ImagePlus className="w-8 h-8 mx-auto text-[#C8F900]" />
                  <p className="text-xs font-bold text-white">{coverUploading ? 'Uploading...' : 'Upload Album Cover'}</p>
                  <p className="text-[10px] text-zinc-400">JPG, PNG or WebP (1000×1000+)</p>
                </div>
              )}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleCoverUpload(f);
                }}
              />
            </label>

            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-zinc-200 mb-1">Album Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Lusaka Nights"
                  className="w-full bg-[#151520] border border-white/15 text-white placeholder:text-zinc-500 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Release Type</label>
                <select value={albumType} onChange={(e) => setAlbumType(e.target.value as AlbumReleaseType)} className="w-full bg-[#151520] border border-white/15 text-white rounded-xl px-3 py-2.5 text-xs font-bold focus:outline-none focus:border-[#C8F900]">
                  <option value="Full Album" className="bg-[#151520] text-white">Full Album</option>
                  <option value="EP" className="bg-[#151520] text-white">EP</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Genre</label>
                <select value={genre} onChange={(e) => setGenre(e.target.value)} className="w-full bg-[#151520] border border-white/15 text-white rounded-xl px-3 py-2.5 text-xs font-bold focus:outline-none focus:border-[#C8F900]">
                  {GENRES.map((g) => <option key={g} value={g} className="bg-[#151520] text-white">{g}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Release Date</label>
                <input type="date" value={releaseDate} onChange={(e) => setReleaseDate(e.target.value)} className="w-full bg-[#151520] border border-white/15 text-white rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-[#C8F900]" />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Artist (Auto-linked)</label>
                <input type="text" disabled value={currentProfile?.displayName || 'Your Artist Profile'} className="w-full bg-[#0B0B12] border border-white/10 rounded-xl px-3 py-2.5 text-xs font-bold text-zinc-300" />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Featured Artists</label>
                <input type="text" value={featuredArtists} onChange={(e) => setFeaturedArtists(e.target.value)} placeholder="e.g. Yo Maps, Chef 187" className="w-full bg-[#151520] border border-white/15 text-white placeholder:text-zinc-500 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-[#C8F900]" />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Producer Credits</label>
                <input type="text" value={producerCredits} onChange={(e) => setProducerCredits(e.target.value)} placeholder="e.g. DJ Mzenga Man" className="w-full bg-[#151520] border border-white/15 text-white placeholder:text-zinc-500 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-[#C8F900]" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-zinc-200 mb-1">Album Description</label>
                <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Describe the story behind your release (also powers Google SEO)..." className="w-full bg-[#151520] border border-white/15 text-white placeholder:text-zinc-500 rounded-xl px-3.5 py-2 text-xs resize-none focus:outline-none focus:border-[#C8F900]" />
              </div>
            </div>
          </div>

          {/* Multi-Track Builder */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display text-sm font-extrabold text-white flex items-center gap-1.5">
                <Music2 className="w-4 h-4 text-[#C8F900]" /> Album Tracklist ({tracks.length} Track{tracks.length === 1 ? '' : 's'})
              </h4>
              <button
                type="button"
                onClick={() =>
                  setTracks((prev) => [
                    ...prev,
                    { id: `tmp_${Date.now()}_${prev.length + 1}`, trackNumber: prev.length + 1, title: '', audioUrl: '', duration: '0:00', durationSec: 0, featuredArtists: '', producerCredits: '' },
                  ])
                }
                className="px-3.5 py-1.5 rounded-full bg-[#151520] hover:bg-[#1E1E2E] border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5 text-[#C8F900]" /> Add Track
              </button>
            </div>
            {tracks.map((tr, idx) => (
              <div key={tr.id} className="rounded-2xl border border-white/10 bg-[#151520] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#C8F900] text-[#05050A] text-xs font-extrabold flex items-center justify-center shrink-0">{idx + 1}</span>
                  <input
                    type="text"
                    value={tr.title}
                    onChange={(e) => setTracks((prev) => prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))}
                    placeholder={`Track ${idx + 1} title`}
                    className="flex-1 min-w-[160px] bg-[#0B0B12] border border-white/15 text-white placeholder:text-zinc-500 rounded-xl px-3 py-1.5 text-xs font-semibold focus:outline-none focus:border-[#C8F900]"
                  />
                  <label className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer inline-flex items-center gap-1 ${tr.audioUrl ? 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-200' : 'bg-[#C8F900] text-[#05050A] font-extrabold'}`}>
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingTrackIdx === idx ? 'Uploading...' : tr.audioUrl ? `Audio Ready (${tr.duration || 'OK'})` : 'Upload Audio'}
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleTrackAudioUpload(idx, f);
                      }}
                    />
                  </label>
                  <button type="button" onClick={() => moveTrack(idx, -1)} className="p-1.5 rounded-lg bg-[#0B0B12] border border-white/15 text-zinc-200 hover:text-white" title="Move up"><ArrowUp className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => moveTrack(idx, 1)} className="p-1.5 rounded-lg bg-[#0B0B12] border border-white/15 text-zinc-200 hover:text-white" title="Move down"><ArrowDown className="w-3.5 h-3.5" /></button>
                  {tracks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setTracks((prev) => prev.filter((_, i) => i !== idx).map((x, i) => ({ ...x, trackNumber: i + 1 })))}
                      className="p-1.5 rounded-lg bg-rose-500/15 border border-rose-400/30 text-rose-200 hover:bg-rose-500/25"
                      title="Remove track"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={tr.featuredArtists || ''}
                    onChange={(e) => setTracks((prev) => prev.map((x, i) => (i === idx ? { ...x, featuredArtists: e.target.value } : x)))}
                    placeholder="Featured artists (optional)"
                    className="bg-[#0B0B12] border border-white/15 text-white placeholder:text-zinc-500 rounded-xl px-3 py-1.5 text-[11px] focus:outline-none focus:border-[#C8F900]"
                  />
                  <input
                    type="text"
                    value={tr.producerCredits || ''}
                    onChange={(e) => setTracks((prev) => prev.map((x, i) => (i === idx ? { ...x, producerCredits: e.target.value } : x)))}
                    placeholder="Producer credit (optional)"
                    className="bg-[#0B0B12] border border-white/15 text-white placeholder:text-zinc-500 rounded-xl px-3 py-1.5 text-[11px] focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Payment Box (Artists Only when fee > 0) */}
          {!isAdmin && !editingAlbumId && albumFeeZmw > 0 && (
            <div className="rounded-2xl border border-[#D946EF]/35 bg-[#D946EF]/10 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#C8F900]" /> One-Time Album Upload Fee: K{albumFeeZmw} ZMW
                </p>
                <span className="text-[11px] font-semibold text-zinc-300">Charged once per album — NOT per track</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setPayMode('mobile_money')} className={`px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 border ${payMode === 'mobile_money' ? 'bg-[#C8F900] text-[#05050A] border-[#C8F900] font-extrabold' : 'bg-[#151520] text-zinc-300 border-white/15'}`}>
                  <Smartphone className="w-3.5 h-3.5" /> Mobile Money
                </button>
                <button type="button" onClick={() => setPayMode('card')} className={`px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 border ${payMode === 'card' ? 'bg-[#C8F900] text-[#05050A] border-[#C8F900] font-extrabold' : 'bg-[#151520] text-zinc-300 border-white/15'}`}>
                  <CreditCard className="w-3.5 h-3.5" /> Visa / Mastercard
                </button>
              </div>
              {payMode === 'mobile_money' && (
                <div className="space-y-2.5">
                  <select value={network} onChange={(e) => setNetwork(e.target.value as MobileMoneyNetwork)} className="w-full sm:w-auto bg-[#151520] border border-white/15 text-white rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:border-[#C8F900]">
                    {NETWORKS.map((n) => <option key={n} value={n} className="bg-[#151520] text-white">{n}</option>)}
                  </select>
                  <MobileMoneyPhoneInput
                    value={phoneNumber}
                    onChange={setPhoneNumber}
                    onNetworkDetected={(net) => setNetwork(net)}
                    required
                  />
                </div>
              )}
            </div>
          )}

          {statusMsg && <p className="text-xs font-semibold text-rose-200 bg-rose-500/15 border border-rose-400/35 rounded-xl px-3 py-2">{statusMsg}</p>}

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={phase === 'submitting' || coverUploading || uploadingTrackIdx !== null}
              className="flex-1 bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] font-extrabold py-3 px-6 rounded-full text-sm disabled:opacity-60 transition-colors"
            >
              {phase === 'submitting'
                ? 'Processing...'
                : editingAlbumId
                  ? 'Save Album Changes'
                  : isAdmin
                    ? 'Publish Album FREE (K0 Admin)'
                    : albumFeeZmw <= 0
                      ? 'Publish Album FREE (K0)'
                      : `Pay K${albumFeeZmw} & Publish Album`}
            </button>
            {editingAlbumId && (
              <button type="button" onClick={resetForm} className="px-4 py-3 rounded-full bg-[#151520] border border-white/15 text-zinc-300 text-xs font-bold">
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      )}

      {/* Existing Albums List */}
      {myAlbums.length > 0 && (
        <div className="ios-card p-6 space-y-3">
          <h4 className="font-display text-sm font-extrabold text-white">My Published Albums ({myAlbums.length})</h4>
          <div className="space-y-2">
            {myAlbums.map((alb) => (
              <div key={String(alb.id)} className="rounded-xl border border-white/10 bg-[#151520] p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {alb.coverUrl ? <img src={String(alb.coverUrl)} alt={String(alb.title)} className="w-12 h-12 rounded-xl object-cover shrink-0 border border-white/10" /> : null}
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-white truncate">{String(alb.title || 'Album')} <span className="text-[#C8F900]">({String(alb.albumType || 'Full Album')})</span></p>
                    <p className="text-[11px] text-zinc-400">{Array.isArray(alb.tracks) ? alb.tracks.length : Array.isArray(alb.trackIds) ? alb.trackIds.length : 0} tracks · {String(alb.releaseDate || '')}</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingAlbumId(String(alb.id));
                      setTitle(String(alb.title || ''));
                      setAlbumType((alb.albumType === 'EP' ? 'EP' : 'Full Album'));
                      setGenre(String(alb.genre || 'Afrobeats'));
                      setReleaseDate(String(alb.releaseDate || new Date().toISOString().slice(0, 10)));
                      setDescription(String(alb.description || ''));
                      setFeaturedArtists(String(alb.featuredArtists || ''));
                      setProducerCredits(String(alb.producerCredits || ''));
                      setCoverUrl(String(alb.coverUrl || ''));
                      if (Array.isArray(alb.tracks) && alb.tracks.length > 0) {
                        setTracks(alb.tracks as AlbumTrackInput[]);
                      }
                      setPhase('form');
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#0B0B12] border border-white/15 text-zinc-200 hover:text-white text-xs font-bold"
                  >
                    Edit
                  </button>
                  <a
                    href={`/album/${encodeURIComponent(String(alb.slug || alb.id))}`}
                    className="px-3.5 py-1.5 rounded-full bg-[#C8F900] text-[#05050A] text-xs font-extrabold inline-flex items-center gap-1"
                  >
                    View <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
