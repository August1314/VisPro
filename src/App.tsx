/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Sparkles, 
  Send, 
  ChevronRight, 
  CheckCircle2, 
  RotateCcw, 
  Image as ImageIcon, 
  Plus, 
  Save, 
  FolderOpen, 
  History,
  Edit2,
  Download,
  Trash2,
  Wand2,
  Search,
  ArrowRight,
  Maximize2,
  Layers,
  Globe,
  Settings,
  User,
  LogOut,
  ThumbsUp,
  Share2,
  X
} from 'lucide-react';
import { 
  analyzeIdea, 
  generatePromptVariants, 
  generateImage, 
  generateVariations,
  upscalePrompt,
  PromptSession, 
  RefinementDimension 
} from './lib/geminiService';
import { db, auth } from './lib/firebase';
import { 
  collection, 
  doc, 
  setDoc, 
  getDocs, 
  query, 
  where, 
  orderBy, 
  limit, 
  onSnapshot,
  addDoc,
  updateDoc,
  increment,
  deleteDoc,
  serverTimestamp,
  getDoc
} from 'firebase/firestore';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';

const STORAGE_KEY = 'prompt_architect_sessions';

const ARTISTIC_MOVEMENTS = ["Digital Art", "Oil Painting", "Hyper-realistic", "Cyberpunk", "Impressionism", "Surrealism", "Minimalism", "Pixel Art"];
const LIGHTING_SCENARIOS = ["Cinematic", "Golden Hour", "Neon Glow", "Soft Studio", "Dramatic Chiaroscuro", "Natural Sunlight", "Ethereal Glow"];
const CAMERA_PERSPECTIVES = ["Wide Angle", "Macro / Close-up", "Bird's Eye View", "Low Angle", "Eye Level", "Depth of Field"];

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export default function App() {
  const [sessions, setSessions] = useState<PromptSession[]>([]);
  const [currentSession, setCurrentSession] = useState<PromptSession | null>(null);
  const [galleryItems, setGalleryItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [ideaInput, setIdeaInput] = useState('');
  const [customInput, setCustomInput] = useState('');
  const [view, setView] = useState<'home' | 'refining' | 'variants' | 'result' | 'gallery' | 'settings'>('home');
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [showStylePanel, setShowStylePanel] = useState(false);
  const [showQuotaModal, setShowQuotaModal] = useState(false);

  const DEFAULT_STYLE_SETTINGS = {
    artisticMovement: "Standard",
    lightingScenario: "Natural",
    cameraPerspective: "Medium Shot"
  };

  const ensureStyleSettings = (session: PromptSession): PromptSession => {
    if (!session.styleSettings) {
      return {
        ...session,
        styleSettings: { ...DEFAULT_STYLE_SETTINGS }
      };
    }
    return session;
  };

  // Authentication
  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
  }, []);

  const login = async () => {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  };

  const logout = () => auth.signOut();

  // Fetch Community Gallery
  useEffect(() => {
    if (view === 'gallery') {
      const q = query(collection(db, 'gallery'), orderBy('timestamp', 'desc'), limit(50));
      return onSnapshot(q, (snapshot) => {
        setGalleryItems(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, 'gallery');
      });
    }
  }, [view]);

  // Fetch User Sessions (from Firestore if logged in, else LocalStorage)
  useEffect(() => {
    if (user) {
      const q = query(collection(db, 'sessions'), where('userId', '==', user.uid), orderBy('updatedAt', 'desc'));
      return onSnapshot(q, (snapshot) => {
        setSessions(snapshot.docs.map(doc => ensureStyleSettings(doc.data() as PromptSession)));
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, 'sessions');
      });
    } else {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        setSessions(Array.isArray(parsed) ? parsed.map(s => ensureStyleSettings(s)) : []);
      }
    }
  }, [user]);

  const saveSession = async (session: PromptSession) => {
    if (user) {
      try {
        // Document size limit check: Firestore has 1MB limit for documents.
        // Base64 images are large. If it's too large, we don't save the image to Firestore.
        let sessionToSave = { ...session, userId: user.uid };
        const serialized = JSON.stringify(sessionToSave);
        if (serialized.length > 900000) {
          console.warn("Session too large for Firestore, removing image from sync.");
          sessionToSave.generatedImageUrl = null;
        }
        await setDoc(doc(db, 'sessions', session.id), sessionToSave);
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `sessions/${session.id}`);
      }
    } else {
      const updated = [session, ...sessions.filter(s => s.id !== session.id)];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      setSessions(updated);
    }
  };

  const createNewSession = async () => {
    if (!ideaInput.trim()) return;
    setLoading(true);
    try {
      const dimensions = await analyzeIdea(ideaInput);
      const newSession: PromptSession = {
        id: crypto.randomUUID(),
        name: ideaInput.slice(0, 30) + (ideaInput.length > 30 ? '...' : ''),
        seedIdea: ideaInput,
        dimensions,
        suggestedVariants: [],
        selectedVariant: null,
        generatedImageUrl: null,
        currentStepIndex: 0,
        updatedAt: Date.now(),
        styleSettings: {
          artisticMovement: "Standard",
          lightingScenario: "Natural",
          cameraPerspective: "Medium Shot"
        }
      };
      setCurrentSession(newSession);
      setView('refining');
    } catch (error: any) {
      if (error?.message?.includes('RESOURCE_EXHAUSTED') || error?.message?.includes('429')) {
        setShowQuotaModal(true);
      }
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleSelection = (selection: string) => {
    if (!currentSession) return;
    const updatedDimensions = [...currentSession.dimensions];
    updatedDimensions[currentSession.currentStepIndex].selection = selection;
    const allConfirmed = updatedDimensions.every(d => d.selection !== '');
    const updatedSession = { ...currentSession, dimensions: updatedDimensions, updatedAt: Date.now() };
    setCurrentSession(updatedSession);
    setCustomInput('');
    if (allConfirmed) handleFinalizeRefinement(updatedSession);
    else {
      const nextStep = currentSession.currentStepIndex + 1;
      if (nextStep < updatedDimensions.length) setCurrentSession({ ...updatedSession, currentStepIndex: nextStep });
    }
  };

  const handleFinalizeRefinement = async (session: PromptSession) => {
    setLoading(true);
    try {
      const variants = await generatePromptVariants(session);
      const updated = { ...session, suggestedVariants: variants };
      setCurrentSession(updated);
      setView('variants');
      saveSession(updated);
    } catch (error: any) {
      if (error?.message?.includes('RESOURCE_EXHAUSTED') || error?.message?.includes('429')) {
        setShowQuotaModal(true);
      }
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectVariant = async (variant: string) => {
    if (!currentSession) return;
    setLoading(true);
    try {
      const imageUrl = await generateImage(variant);
      const updatedSession = {
        ...currentSession,
        selectedVariant: variant,
        generatedImageUrl: imageUrl,
        updatedAt: Date.now()
      };
      setCurrentSession(updatedSession);
      setView('result');
      saveSession(updatedSession);
    } catch (error: any) {
      if (error?.message?.includes('RESOURCE_EXHAUSTED') || error?.message?.includes('429')) {
        setShowQuotaModal(true);
      }
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleVariation = async () => {
    if (!currentSession?.selectedVariant) return;
    setLoading(true);
    try {
      const variations = await generateVariations(currentSession.selectedVariant);
      setCurrentSession({ ...currentSession, suggestedVariants: variations });
      setView('variants');
    } catch (error: any) {
      if (error?.message?.includes('RESOURCE_EXHAUSTED') || error?.message?.includes('429')) {
        setShowQuotaModal(true);
      }
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleUpscale = async () => {
    if (!currentSession?.selectedVariant) return;
    setLoading(true);
    try {
      const upscaled = await upscalePrompt(currentSession.selectedVariant);
      const imageUrl = await generateImage(upscaled);
      const updated = {
        ...currentSession,
        selectedVariant: upscaled,
        generatedImageUrl: imageUrl,
        updatedAt: Date.now()
      };
      setCurrentSession(updated);
      saveSession(updated);
    } catch (error: any) {
      if (error?.message?.includes('RESOURCE_EXHAUSTED') || error?.message?.includes('429')) {
        setShowQuotaModal(true);
      }
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const shareToGallery = async () => {
    if (!currentSession?.generatedImageUrl || !user) return;
    
    // Check size before sharing
    const serialized = JSON.stringify({
      prompt: currentSession.selectedVariant,
      imageUrl: currentSession.generatedImageUrl,
      userName: user.displayName || 'Architect',
      userId: user.uid,
      timestamp: Date.now(),
      likes: 0
    });

    if (serialized.length > 1000000) {
      alert('The generated image is too high-resolution to share to the community gallery in this environment (max 1MB per document).');
      return;
    }

    try {
      const itemId = crypto.randomUUID();
      await setDoc(doc(db, 'gallery', itemId), {
        id: itemId,
        prompt: currentSession.selectedVariant,
        imageUrl: currentSession.generatedImageUrl,
        userName: user.displayName || 'Architect',
        userId: user.uid,
        timestamp: Date.now(),
        likes: 0
      });
      alert('Shared with the community!');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'gallery');
    }
  };

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 font-sans overflow-hidden">
      {/* Sidebar */}
      <aside className="w-72 h-full bg-white border-r border-slate-200 flex flex-col shrink-0">
        <div className="p-6 border-b border-slate-100">
          <div className="flex items-center gap-2 mb-8 group cursor-pointer" onClick={() => { setView('home'); setCurrentSession(null); }}>
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center shadow-lg shadow-indigo-200">
              <Wand2 size={18} className="text-white" />
            </div>
            <h1 className="font-bold text-lg tracking-tight">AetherFlow</h1>
          </div>

          <nav className="space-y-1 mb-8">
            <button 
              onClick={() => { setView('home'); setCurrentSession(null); setIdeaInput(''); }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all ${view === 'home' && !currentSession ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              <Plus size={18} />
              New Session
            </button>
            <button 
              onClick={() => setView('gallery')}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all ${view === 'gallery' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              <Globe size={18} />
              Community
            </button>
          </nav>

          {currentSession && (
            <div className="mb-6">
              <h3 className="text-[10px] uppercase tracking-widest text-slate-400 font-semibold mb-4">Current Build</h3>
              <div className="space-y-2">
                {currentSession.dimensions.map((dim, idx) => (
                  <div key={idx} className={`p-3 rounded-lg border flex justify-between items-start transition-all cursor-pointer ${dim.selection ? 'bg-slate-50 border-slate-100' : 'border-dashed border-slate-200 opacity-50'}`} onClick={() => { setView('refining'); setCurrentSession({...currentSession, currentStepIndex: idx}); }}>
                    <div className="flex flex-col">
                      <span className="text-[10px] text-indigo-600 font-bold uppercase">{dim.name}</span>
                      <span className="text-xs font-medium truncate max-w-[120px]">{dim.selection || 'Pending...'}</span>
                    </div>
                    {dim.selection && <Edit2 size={12} className="text-slate-300" />}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <h3 className="text-[10px] uppercase tracking-widest text-slate-400 font-semibold mb-4">Architecture History</h3>
          <div className="space-y-2">
            {sessions.map(s => (
              <button 
                key={s.id}
                onClick={() => { setCurrentSession(s); setView(s.generatedImageUrl ? 'result' : 'refining'); }}
                className={`w-full text-left p-2 rounded-lg text-xs flex items-center gap-2 transition-all ${currentSession?.id === s.id ? 'bg-indigo-50 text-indigo-700 font-medium' : 'text-slate-600 hover:bg-slate-50'}`}
              >
                <div className={`w-1.5 h-1.5 rounded-full ${s.generatedImageUrl ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                <span className="truncate">{s.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="p-6 border-t border-slate-100">
          {user ? (
            <div className="flex items-center gap-3">
              <img src={user.photoURL || ''} className="w-8 h-8 rounded-full border border-slate-200" alt="" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold truncate">{user.displayName}</p>
                <button onClick={logout} className="text-[10px] text-slate-400 hover:text-red-500 flex items-center gap-1">
                  <LogOut size={10} /> Logout
                </button>
              </div>
            </div>
          ) : (
            <button onClick={login} className="w-full flex items-center justify-center gap-2 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold shadow-md shadow-indigo-100">
              <User size={14} /> Log In with Google
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col relative overflow-hidden bg-white">
        <header className="h-16 border-b border-slate-100 flex items-center justify-between px-8 bg-white/80 backdrop-blur-md sticky top-0 z-20">
          <div className="flex items-center gap-4">
            {view !== 'home' && (
              <button onClick={() => setView('home')} className="text-slate-400 hover:text-slate-900 transition-colors">
                <RotateCcw size={18} />
              </button>
            )}
            <h2 className="text-sm font-bold text-slate-400 uppercase tracking-widest">
              {view === 'gallery' ? 'Community Gallery' : currentSession ? currentSession.name : 'Visions'}
            </h2>
          </div>
          <div className="flex items-center gap-4">
            <button onClick={() => setShowStylePanel(!showStylePanel)} className={`p-2 rounded-lg transition-all ${showStylePanel ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-400 hover:bg-slate-50'}`}>
              <Settings size={20} />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto">
          <AnimatePresence mode="wait">
            {view === 'home' && (
              <motion.div key="home" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="p-10 max-w-2xl mx-auto w-full flex flex-col items-center justify-center h-full">
                <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center mb-8">
                  <Sparkles size={32} />
                </div>
                <h2 className="text-4xl font-light text-slate-900 text-center mb-4 tracking-tight">Architect your <span className="font-bold underline decoration-indigo-200 underline-offset-4">Imagination.</span></h2>
                <p className="text-slate-500 text-center mb-10">Describe a vision, and we'll craft the perfect prompt together.</p>
                <div className="w-full relative">
                  <textarea 
                    value={ideaInput}
                    onChange={(e) => setIdeaInput(e.target.value)}
                    placeholder="E.g. A serene zen garden floating in the stratosphere..."
                    className="w-full h-32 p-6 bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-100 focus:border-indigo-600 transition-all text-lg font-light leading-relaxed resize-none"
                  />
                  <button 
                    disabled={!ideaInput.trim() || loading}
                    onClick={createNewSession}
                    className="absolute bottom-4 right-4 bg-indigo-600 text-white px-6 py-2 rounded-xl font-bold text-sm shadow-xl shadow-indigo-200 hover:bg-indigo-700 transition-all disabled:opacity-50"
                  >
                    {loading ? 'Analyzing...' : 'Begin Build'}
                  </button>
                </div>
              </motion.div>
            )}

            {view === 'refining' && currentSession && (
              <motion.div key="refinement" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-10 max-w-4xl mx-auto w-full">
                <div className="mb-12">
                  <div className="flex items-center gap-3 mb-4">
                    <span className="px-3 py-1 bg-indigo-100 text-indigo-700 text-[10px] font-bold rounded uppercase tracking-wide">
                      Step {currentSession.currentStepIndex + 1} of {currentSession.dimensions.length}
                    </span>
                    <div className="h-1 flex-1 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-indigo-600 transition-all duration-700" style={{ width: `${((currentSession.currentStepIndex + 1) / currentSession.dimensions.length) * 100}%` }} />
                    </div>
                  </div>
                  <h2 className="text-3xl font-light text-slate-800 leading-tight">
                    {currentSession.dimensions[currentSession.currentStepIndex].question}
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
                  {currentSession.dimensions[currentSession.currentStepIndex].options.map((opt, i) => (
                    <button key={i} onClick={() => handleSelection(opt)} className="group p-6 bg-white border border-slate-200 rounded-2xl text-left hover:border-indigo-600 hover:shadow-xl hover:shadow-indigo-50 transition-all flex flex-col justify-between aspect-square">
                      <div className="w-full aspect-video bg-slate-50 rounded-lg mb-4 flex items-center justify-center opacity-40 group-hover:opacity-100 group-hover:bg-indigo-50 transition-all">
                        <ImageIcon size={24} className="text-slate-300 group-hover:text-indigo-400" />
                      </div>
                      <div>
                        <h4 className="font-bold text-slate-900 group-hover:text-indigo-600 transition-colors uppercase text-[10px] tracking-widest mb-1">Option {i + 1}</h4>
                        <p className="text-sm font-medium text-slate-600 group-hover:text-slate-900 transition-colors">{opt}</p>
                      </div>
                    </button>
                  ))}
                </div>

                <div className="max-w-xl">
                  <label className="text-[10px] uppercase font-bold text-slate-400 mb-2 block tracking-widest">Or provide bespoke detail</label>
                  <div className="flex gap-2">
                    <input 
                      type="text" 
                      value={customInput}
                      onChange={(e) => setCustomInput(e.target.value)}
                      placeholder="Add custom nuances..." 
                      className="flex-1 px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-100 focus:border-indigo-600"
                      onKeyDown={(e) => e.key === 'Enter' && customInput && handleSelection(customInput)}
                    />
                    <button onClick={() => customInput && handleSelection(customInput)} className="bg-indigo-600 text-white px-6 rounded-xl text-sm font-medium hover:bg-indigo-700 transition-all">Submit</button>
                  </div>
                </div>
              </motion.div>
            )}

            {view === 'variants' && currentSession && (
              <motion.div key="variants" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-10 max-w-4xl mx-auto w-full">
                <div className="mb-12 text-center">
                  <h2 className="text-3xl font-light mb-2">Finalizing the <span className="font-bold text-indigo-600">Architected Prompt</span></h2>
                  <p className="text-slate-500">Choose the formulation that resonates most with your vision.</p>
                </div>
                <div className="space-y-4">
                  {currentSession.suggestedVariants.map((v, i) => (
                    <div key={i} className="group p-8 bg-white border border-slate-200 rounded-3xl hover:border-indigo-600 hover:shadow-2xl hover:shadow-indigo-50 transition-all flex items-start gap-8">
                      <div className="flex-1">
                        <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-widest mb-4 block">Manifesto 0{i + 1}</span>
                        <p className="text-lg text-slate-700 italic font-medium leading-relaxed">"{v}"</p>
                      </div>
                      <button onClick={() => handleSelectVariant(v)} className="shrink-0 self-center px-8 py-3 bg-indigo-600 text-white rounded-xl text-sm font-bold shadow-lg shadow-indigo-100 hover:bg-indigo-700 transition-all">Select</button>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {view === 'result' && currentSession && (
              <motion.div key="result" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-10 max-w-6xl mx-auto w-full">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-start">
                  <div className="space-y-6">
                    <div className="relative group rounded-[32px] overflow-hidden shadow-2xl bg-slate-100 border border-slate-200">
                      {currentSession.generatedImageUrl ? (
                        <img src={currentSession.generatedImageUrl} alt="" className="w-full h-full object-cover aspect-square" />
                      ) : (
                        <div className="aspect-square flex flex-col items-center justify-center p-20 gap-4">
                          <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                          <p className="text-sm font-medium text-slate-400">Rendering Scene...</p>
                        </div>
                      )}
                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-all duration-500 flex items-center justify-center gap-4 opacity-0 group-hover:opacity-100">
                        <button className="p-3 bg-white text-indigo-600 rounded-full shadow-xl hover:scale-110 transition-transform"><Download size={20} /></button>
                        <button onClick={shareToGallery} className="p-3 bg-white text-indigo-600 rounded-full shadow-xl hover:scale-110 transition-transform"><Share2 size={20} /></button>
                      </div>
                    </div>
                    
                    <div className="flex justify-center gap-3">
                      <button onClick={handleUpscale} className="flex-1 flex items-center justify-center gap-2 py-4 bg-slate-900 text-white rounded-2xl text-sm font-bold hover:bg-slate-800 transition-all shadow-lg shadow-slate-200">
                        <Maximize2 size={18} /> High-Res Upscale
                      </button>
                      <button onClick={handleVariation} className="flex-1 flex items-center justify-center gap-2 py-4 bg-white border border-slate-200 text-slate-900 rounded-2xl text-sm font-bold hover:bg-slate-50 transition-all">
                        <Layers size={18} /> Generate Variations
                      </button>
                    </div>
                  </div>

                  <div className="py-6">
                    <h2 className="text-4xl font-light text-slate-900 mb-8 leading-tight">Masterpiece <span className="font-bold underline decoration-indigo-200 underline-offset-8">Manifested.</span></h2>
                    <div className="space-y-8">
                      <div>
                        <h4 className="text-[10px] uppercase font-bold text-slate-400 tracking-widest mb-3">Architected Formula</h4>
                        <div className="p-6 bg-slate-50 border border-slate-100 rounded-2xl text-slate-700 italic text-lg leading-relaxed shadow-inner">
                          "{currentSession.selectedVariant}"
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="p-4 border border-slate-100 rounded-2xl bg-white shadow-sm">
                          <span className="text-[10px] font-bold text-indigo-600 uppercase mb-1 block">Style</span>
                          <p className="text-sm font-medium text-slate-800">{currentSession.styleSettings?.artisticMovement || 'Standard'}</p>
                        </div>
                        <div className="p-4 border border-slate-100 rounded-2xl bg-white shadow-sm">
                          <span className="text-[10px] font-bold text-indigo-600 uppercase mb-1 block">Lighting</span>
                          <p className="text-sm font-medium text-slate-800">{currentSession.styleSettings?.lightingScenario || 'Natural'}</p>
                        </div>
                      </div>

                      <button onClick={() => setView('refining')} className="flex items-center gap-2 text-slate-400 hover:text-indigo-600 transition-colors text-sm font-medium">
                        <RotateCcw size={16} /> Redesign Visual Specs
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {view === 'gallery' && (
              <motion.div key="gallery" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-10 max-w-7xl mx-auto w-full">
                <div className="mb-12">
                  <h2 className="text-4xl font-light text-slate-900 mb-2">Community <span className="font-bold">Gallery</span></h2>
                  <p className="text-slate-500">Explore visions architected by the collective consciousness.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
                  {galleryItems.map(item => (
                    <motion.div whileHover={{ y: -8 }} key={item.id} className="group bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm hover:shadow-2xl hover:shadow-indigo-100 transition-all">
                      <div className="aspect-square relative overflow-hidden bg-slate-100">
                        <img src={item.imageUrl} alt="" className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700" />
                        <div className="absolute top-4 left-4">
                          <span className="px-2 py-1 bg-white/90 backdrop-blur text-[10px] font-bold text-indigo-600 rounded shadow-sm uppercase tracking-wider">{item.userName}</span>
                        </div>
                      </div>
                      <div className="p-5">
                        <p className="text-xs text-slate-500 italic mb-4 line-clamp-2">"{item.prompt}"</p>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3 text-slate-400">
                            <button 
                              onClick={async () => {
                                try {
                                  await updateDoc(doc(db, 'gallery', item.id), { likes: increment(1) });
                                } catch (e) {
                                  handleFirestoreError(e, OperationType.UPDATE, `gallery/${item.id}`);
                                }
                              }}
                              className="flex items-center gap-1.5 text-xs hover:text-pink-500 transition-colors"
                            >
                              <ThumbsUp size={14} /> {item.likes || 0}
                            </button>
                            <button className="flex items-center gap-1.5 text-xs hover:text-indigo-600 transition-colors" onClick={() => { setIdeaInput(item.prompt); setView('home'); }}><RotateCcw size={14} /> Remix</button>
                          </div>
                          <span className="text-[10px] text-slate-300 font-medium uppercase tracking-tighter">{new Date(item.timestamp).toLocaleDateString()}</span>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Style Panel */}
        <AnimatePresence>
          {showStylePanel && currentSession && (
            <motion.div initial={{ x: 400 }} animate={{ x: 0 }} exit={{ x: 400 }} className="absolute right-0 top-16 bottom-0 w-80 bg-white border-l border-slate-200 shadow-2xl z-30 p-8 overflow-y-auto">
              <div className="flex items-center justify-between mb-10">
                <h3 className="font-bold text-xs uppercase tracking-widest text-slate-400">Visual Settings</h3>
                <button onClick={() => setShowStylePanel(false)} className="text-slate-300 hover:text-slate-900 transition-colors"><X size={20} /></button>
              </div>

              <div className="space-y-10">
                <div>
                  <label className="text-[10px] font-bold uppercase text-indigo-600 block mb-4">Artistic Movement</label>
                  <div className="grid grid-cols-2 gap-2">
                    {ARTISTIC_MOVEMENTS.map(m => (
                      <button 
                        key={m} 
                        onClick={() => setCurrentSession({...currentSession, styleSettings: {...(currentSession.styleSettings || DEFAULT_STYLE_SETTINGS), artisticMovement: m}})}
                        className={`px-3 py-2 text-[10px] font-bold rounded-lg border transition-all ${currentSession.styleSettings?.artisticMovement === m ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-slate-100 text-slate-500 hover:bg-slate-50'}`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase text-indigo-600 block mb-4">Lighting Scenario</label>
                  <div className="grid grid-cols-2 gap-2">
                    {LIGHTING_SCENARIOS.map(s => (
                      <button 
                        key={s} 
                        onClick={() => setCurrentSession({...currentSession, styleSettings: {...(currentSession.styleSettings || DEFAULT_STYLE_SETTINGS), lightingScenario: s}})}
                        className={`px-3 py-2 text-[10px] font-bold rounded-lg border transition-all ${currentSession.styleSettings?.lightingScenario === s ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-slate-100 text-slate-500 hover:bg-slate-50'}`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase text-indigo-600 block mb-4">Perspective</label>
                  <div className="grid grid-cols-2 gap-2">
                    {CAMERA_PERSPECTIVES.map(p => (
                      <button 
                        key={p} 
                        onClick={() => setCurrentSession({...currentSession, styleSettings: {...(currentSession.styleSettings || DEFAULT_STYLE_SETTINGS), cameraPerspective: p}})}
                        className={`px-3 py-2 text-[10px] font-bold rounded-lg border transition-all ${currentSession.styleSettings?.cameraPerspective === p ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-slate-100 text-slate-500 hover:bg-slate-50'}`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button onClick={() => { setShowStylePanel(false); handleFinalizeRefinement(currentSession); }} className="w-full mt-12 py-3 bg-indigo-600 text-white font-bold rounded-xl text-xs shadow-lg shadow-indigo-100">Update Architected Prompt</button>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {showQuotaModal && (
            <motion.div 
              initial={{ opacity: 0 }} 
              animate={{ opacity: 1 }} 
              exit={{ opacity: 0 }} 
              className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-6"
            >
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }} 
                animate={{ scale: 1, opacity: 1 }} 
                className="bg-white rounded-[32px] overflow-hidden max-w-md w-full shadow-2xl"
              >
                <div className="p-10 text-center">
                  <div className="w-16 h-16 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center mb-6 mx-auto">
                    <History size={32} />
                  </div>
                  <h3 className="text-2xl font-bold text-slate-900 mb-2">Refinery Capacity Reached</h3>
                  <p className="text-slate-500 mb-8">Your session's creative quota has been exhausted. Architecture limits reached for this window.</p>
                  
                  <div className="space-y-3">
                    <button 
                      onClick={() => { setShowQuotaModal(false); setView('home'); setCurrentSession(null); }}
                      className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-bold text-sm shadow-xl shadow-indigo-100 hover:bg-indigo-700 transition-all"
                    >
                      New Architecture Session
                    </button>
                    <button 
                      onClick={() => setShowQuotaModal(false)}
                      className="w-full py-4 bg-slate-50 text-slate-600 rounded-2xl font-bold text-sm hover:bg-slate-100 transition-all"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Loading Overlay */}
      {loading && (
        <div className="fixed inset-0 z-[100] bg-white/60 backdrop-blur-md flex flex-col items-center justify-center gap-6">
          <div className="w-20 h-20 bg-indigo-600 rounded-3xl flex items-center justify-center shadow-2xl shadow-indigo-200 animate-pulse">
            <Wand2 size={40} className="text-white" />
          </div>
          <div className="flex flex-col items-center">
            <p className="text-indigo-600 font-bold uppercase tracking-[0.4em] text-xs mb-2">Architecting Perception</p>
            <div className="w-48 h-1 bg-indigo-100 rounded-full overflow-hidden">
              <motion.div initial={{ x: -200 }} animate={{ x: 200 }} transition={{ repeat: Infinity, duration: 1.5, ease: "linear" }} className="w-48 h-full bg-indigo-600" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
