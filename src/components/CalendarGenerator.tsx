import React, { useState, useRef } from 'react';
import Papa from 'papaparse';
import axios from 'axios';
import { 
  Upload, 
  Play, 
  Pause, 
  Image as ImageIcon,
  Link as LinkIcon,
  Copy,
  ExternalLink,
  Settings2,
  Sparkles,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  X,
  Loader2,
  RefreshCw,
  Palette,
  ChevronLeft,
  ChevronRight,
  Search,
  Brain,
  GraduationCap
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { generateCalendarImage, enhancePrompt, analyzeMoodboard, discoverNewStyles, type TypographyPlan } from '@/src/lib/gemini';
import { generateFigmaScript } from '@/src/lib/figma';
import { motion, AnimatePresence } from 'motion/react';
import { supabase, isSupabaseConfigured } from '@/src/lib/supabase';
import { storage } from '@/src/lib/storage';
import { resizeImage } from '@/src/lib/images';

type CalendarDay = {
  id: string;
  date: string;
  month: string;
  idea: string;
  phrase: string;
  prompt: string;
  enhancedPrompt?: string;
  typographyPlan?: TypographyPlan;
  imageUrl?: string;
  referenceImage?: string;
  selectedStyleId?: string;
  status: 'idle' | 'enhancing' | 'generating' | 'completed' | 'error';
  error?: string;
};

export default function CalendarGenerator() {
  const [days, setDays] = useState<CalendarDay[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [activeTab, setActiveTab] = useState('upload');
  const [urls, setUrls] = useState<string[]>(['']);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [moodboardImages, setMoodboardImages] = useState<{ id: string, data: string, mimeType: string, preview: string, stylePrompt?: string }[]>([]);
  const [moodboardStyle, setMoodboardStyle] = useState<string | null>(null);
  const [palette, setPalette] = useState<string>('');
  const [isAnalyzingMoodboard, setIsAnalyzingMoodboard] = useState(false);
  const [discoveredStyles, setDiscoveredStyles] = useState<{ id: string, name: string, description: string, previewUrl?: string, stylePrompt: string }[]>([]);
  const [isSearchingStyles, setIsSearchingStyles] = useState(false);
  const [learnedStyles, setLearnedStyles] = useState<{ id: string, name: string, stylePrompt: string }[]>([]);
  const [showTypographyOverlay, setShowTypographyOverlay] = useState(false);
  const [isSyncingWithCloud, setIsSyncingWithCloud] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmRegenAll, setConfirmRegenAll] = useState(false);
  const [currentProcessingIndex, setCurrentProcessingIndex] = useState<number | null>(null);
  const [totalToProcess, setTotalToProcess] = useState<number>(0);
  const [currentStep, setCurrentStep] = useState<'data' | 'style' | 'generate' | 'export'>('data');
  const isGeneratingRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const copyToClipboard = async (text: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        textArea.style.top = "-9999px";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        const successful = document.execCommand('copy');
        textArea.remove();
        if (!successful) throw new Error('Fallback copy failed');
      }
      toast.success('Figma script copied to clipboard!');
    } catch (err) {
      console.error('Copy failed:', err);
      toast.error('Failed to copy. Please try selecting the text manually if possible.');
    }
  };

  // Persist data to robust storage
  React.useEffect(() => {
    if (isInitialLoad) return;
    storage.saveState('calendula_urls', urls);
  }, [urls, isInitialLoad]);

  React.useEffect(() => {
    if (isInitialLoad) return;
    storage.saveState('calendula_palette', palette);
  }, [palette, isInitialLoad]);

  React.useEffect(() => {
    if (isInitialLoad) return;
    storage.saveState('calendula_moodboard_style', moodboardStyle);
  }, [moodboardStyle, isInitialLoad]);

  React.useEffect(() => {
    if (isInitialLoad) return;
    storage.saveState('calendula_moodboard', moodboardImages);
  }, [moodboardImages, isInitialLoad]);

  React.useEffect(() => {
    if (isInitialLoad) return;
    const now = new Date().toISOString();
    localStorage.setItem('calendula_last_local_update', now);
    storage.saveState('calendula_days', days);
  }, [days, isInitialLoad]);

  React.useEffect(() => {
    if (isInitialLoad) return;
    storage.saveState('calendula_learned_styles', learnedStyles);
  }, [learnedStyles, isInitialLoad]);

  // Cloud Sync Functions
  const saveToCloud = async (silent = false) => {
    if (!isSupabaseConfigured) {
      if (!silent) toast.error('Supabase is not configured.');
      return;
    }

    if (isSyncingWithCloud && silent) return;

    setIsSyncingWithCloud(true);
    let toastId;
    if (!silent) toastId = toast.loading('Syncing with Supabase...');

    try {
      const now = new Date().toISOString();
      
      // 1. Save Settings (Lightweight)
      const settingsData = {
        urls,
        palette,
        moodboardStyle,
        learnedStyles,
        _timestamp: now,
        _type: 'settings'
      };

      const { error: settingsError } = await supabase
        .from('calendula_data')
        .upsert({ id: 'project-settings', content: settingsData, updated_at: now });
      
      if (settingsError) throw settingsError;

      // 2. Save Moodboard (Medium)
      const moodboardData = {
        images: moodboardImages.map(({ preview, ...rest }) => rest),
        _timestamp: now,
        _type: 'moodboard'
      };

      const { error: moodError } = await supabase
        .from('calendula_data')
        .upsert({ id: 'project-moodboard', content: moodboardData, updated_at: now });
      
      if (moodError) throw moodError;

      // 3. Save Days in Chunks (Heavy)
      // Split days into single-day chunks to avoid timeouts (1 day per chunk)
      const chunkSize = 1;
      for (let i = 0; i < days.length; i += chunkSize) {
        const chunk = days.slice(i, i + chunkSize);
        const chunkData = {
          days: chunk.map(d => ({ ...d, imageUrl: d.imageUrl })),
          _timestamp: now,
          _type: `days-chunk-${Math.floor(i / chunkSize)}`
        };

        const { error: chunkError } = await supabase
          .from('calendula_data')
          .upsert({ 
            id: `project-days-chunk-${Math.floor(i / chunkSize)}`, 
            content: chunkData, 
            updated_at: now 
          });
        
        if (chunkError) {
          if (chunkError.code === '57014') {
            throw new Error(`Cloud timeout on chunk ${Math.floor(i / chunkSize) + 1}. Progress saved LOCALLY.`);
          }
          throw chunkError;
        }
      }

      setLastSyncedAt(new Date().toLocaleTimeString());
      if (!silent && toastId) toast.success('Synced with Cloud!', { id: toastId });
    } catch (error: any) {
      console.error('Cloud sync error:', error);
      if (!silent && toastId) toast.error(error.message, { id: toastId });
    } finally {
      setIsSyncingWithCloud(false);
    }
  };

  const loadFromCloud = async () => {
    if (!isSupabaseConfigured) return;

    setIsSyncingWithCloud(true);
    try {
      // Load all project rows
      const { data, error } = await supabase
        .from('calendula_data')
        .select('id, content, updated_at')
        .like('id', 'project-%');

      if (error) throw error;
      if (!data || data.length === 0) return;

      // Find the latest update timestamp across all chunks
      const latestUpdate = data.reduce((latest, row) => {
        const rowTime = new Date(row.updated_at).getTime();
        return rowTime > latest ? rowTime : latest;
      }, 0);

      // Compare with local
      const localTimestamp = localStorage.getItem('calendula_last_local_update');
      const localTime = localTimestamp ? new Date(localTimestamp).getTime() : 0;

      if (latestUpdate <= localTime && localTime !== 0) {
        console.log('Local version is newer or equal. Skipping cloud load.');
        return;
      }

      // Reassemble data
      let newUrls = urls;
      let newPalette = palette;
      let newMoodStyle = moodboardStyle;
      let newLearnedStyles = learnedStyles;
      let newMoodImages = moodboardImages;
      let newDays: CalendarDay[] = [];
      const dayChunks: Record<string, CalendarDay[]> = {};

      data.forEach(row => {
        const content = row.content;
        if (row.id === 'project-settings') {
          if (content.urls) newUrls = content.urls;
          if (content.palette) newPalette = content.palette;
          if (content.moodboardStyle) newMoodStyle = content.moodboardStyle;
          if (content.learnedStyles) newLearnedStyles = content.learnedStyles;
        } else if (row.id === 'project-moodboard') {
          if (content.images) {
            newMoodImages = content.images.map((img: any) => ({
              ...img,
              preview: `data:${img.mimeType};base64,${img.data}`
            }));
          }
        } else if (row.id.startsWith('project-days-chunk-')) {
          if (content.days) {
            dayChunks[row.id] = content.days;
          }
        }
      });

      // Sort and flatten day chunks
      const sortedChunkIds = Object.keys(dayChunks).sort((a, b) => {
        const numA = parseInt(a.replace('project-days-chunk-', ''));
        const numB = parseInt(b.replace('project-days-chunk-', ''));
        return numA - numB;
      });
      
      sortedChunkIds.forEach(id => {
        newDays = [...newDays, ...dayChunks[id]];
      });

      if (newDays.length > 0) {
        setDays(newDays);
      }
      
      setUrls(newUrls);
      setPalette(newPalette);
      setMoodboardStyle(newMoodStyle);
      setLearnedStyles(newLearnedStyles);
      setMoodboardImages(newMoodImages);
      setLastSyncedAt(new Date(latestUpdate).toLocaleTimeString());
      toast.success('Loaded latest version from Cloud');
    } catch (error: any) {
      console.error('Cloud load error:', error);
    } finally {
      setIsSyncingWithCloud(false);
    }
  };

  // Auto-save to Cloud when data changes (debounced)
  React.useEffect(() => {
    if (!isSupabaseConfigured || (days.length === 0 && moodboardImages.length === 0)) return;
    
    const timer = setTimeout(() => {
      saveToCloud(true);
    }, 5000); // Auto-save after 5 seconds of inactivity

    return () => clearTimeout(timer);
  }, [urls, palette, moodboardStyle, moodboardImages, days]);

  // Check for API key on mount and load from storage
  React.useEffect(() => {
    const init = async () => {
      // 1. Load from robust local storage first
      const savedUrls = await storage.loadState<string[]>('calendula_urls', ['']);
      const savedPalette = await storage.loadState<string>('calendula_palette', '');
      const savedMoodStyle = await storage.loadState<string | null>('calendula_moodboard_style', null);
      const savedMoodImages = await storage.loadState<any[]>('calendula_moodboard', []);
      const savedDays = await storage.loadState<CalendarDay[]>('calendula_days', []);
      const savedLearnedStyles = await storage.loadState<any[]>('calendula_learned_styles', []);

      setUrls(savedUrls);
      setPalette(savedPalette);
      setMoodboardStyle(savedMoodStyle);
      setMoodboardImages(savedMoodImages.map(img => ({
        ...img,
        preview: img.preview || `data:${img.mimeType};base64,${img.data}`
      })));
      setDays(savedDays);
      setLearnedStyles(savedLearnedStyles);
      
      setIsInitialLoad(false);

      // 2. Check API Key
      if ((window as any).aistudio?.hasSelectedApiKey) {
        const selected = await (window as any).aistudio.hasSelectedApiKey();
        setHasApiKey(selected);
      }
      
      // 3. Load from Cloud if configured (overwrites local if newer)
      if (isSupabaseConfigured) {
        loadFromCloud();
      }
    };
    init();
  }, []);

  const handleSelectKey = async () => {
    if ((window as any).aistudio?.openSelectKey) {
      await (window as any).aistudio.openSelectKey();
      setHasApiKey(true);
    }
  };

  const clearAllData = async () => {
    toast.loading('Clearing all data...', { id: 'clear-data' });
    try {
      await storage.clearAll();
      localStorage.clear();
      
      // Reset all states manually instead of reload
      setDays([]);
      setUrls(['']);
      setPalette('');
      setMoodboardStyle(null);
      setMoodboardImages([]);
      setProgress(0);
      setIsGenerating(false);
      isGeneratingRef.current = false;
      setConfirmClear(false);
      
      toast.success('All data cleared', { id: 'clear-data' });
    } catch (error) {
      toast.error('Failed to clear data', { id: 'clear-data' });
    }
  };

  const regenerateAll = async () => {
    if (days.length === 0) return;
    setIsGenerating(true);
    setDays(prev => prev.map(d => ({ ...d, status: 'idle', error: undefined, imageUrl: undefined })));
    setProgress(0);
    toast.loading('Resetting and starting regeneration...', { id: 'regen-batch' });
    
    setTimeout(() => {
      generateBatch();
      toast.success('Regeneration started', { id: 'regen-batch' });
    }, 500);
    setConfirmRegenAll(false);
  };

  const parseGoogleSheetUrl = (url: string) => {
    // 0. If it's already a direct CSV/export link, use it as is
    if (url.includes('output=csv') || url.includes('format=csv')) {
      return { url, isDirect: true };
    }

    // 1. Check for "Published to web" format (/d/e/...)
    const pubMatch = url.match(/\/spreadsheets\/d\/e\/([a-zA-Z0-9-_]+)/);
    if (pubMatch) {
      const gidMatch = url.match(/gid=([0-9]+)/);
      return { 
        id: pubMatch[1], 
        gid: gidMatch ? gidMatch[1] : '0', 
        isPublished: true,
        isDirect: false
      };
    }

    // 2. Check for standard format (/d/...)
    const stdMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (stdMatch) {
      const gidMatch = url.match(/gid=([0-9]+)/);
      return { 
        id: stdMatch[1], 
        gid: gidMatch ? gidMatch[1] : '0', 
        isPublished: false,
        isDirect: false
      };
    }

    return null;
  };

  const fetchAllUrls = async () => {
    let allParsedDays: CalendarDay[] = [];
    toast.loading('Fetching data from all tabs...');

    for (const url of urls) {
      if (!url) continue;
      const sheetInfo = parseGoogleSheetUrl(url);
      if (!sheetInfo) {
        toast.error(`Invalid URL format: ${url.substring(0, 30)}...`);
        continue;
      }

      try {
        let fetchUrl = '';
        if (sheetInfo.isDirect) {
          fetchUrl = sheetInfo.url!;
        } else {
          fetchUrl = sheetInfo.isPublished
            ? `https://docs.google.com/spreadsheets/d/e/${sheetInfo.id}/pub?output=csv&gid=${sheetInfo.gid}`
            : `https://docs.google.com/spreadsheets/d/${sheetInfo.id}/export?format=csv&gid=${sheetInfo.gid}`;
        }

        console.log('Fetching from:', fetchUrl);
        const response = await axios.get(fetchUrl);
        
        await new Promise((resolve) => {
          Papa.parse(response.data, {
            header: true,
            skipEmptyLines: true,
            trimStep: true,
            complete: (results) => {
              if (results.data.length === 0) {
                console.warn('No data rows found in CSV');
                resolve(null);
                return;
              }

              // Debug: log headers
              const headers = Object.keys(results.data[0]);
              console.log('Detected headers:', headers);
              
              const parsed = results.data.map((row: any, index: number) => {
                // Find keys case-insensitively and trimmed
                const getVal = (possibleKeys: string[]) => {
                  const key = Object.keys(row).find(k => 
                    possibleKeys.some(pk => k.trim().toLowerCase() === pk.toLowerCase())
                  );
                  return key ? row[key] : '';
                };

                const idea = getVal(['Идея иллюстрации', 'idea', 'illustration idea', 'идея', 'description', 'описание']);
                
                return {
                  id: `day-${allParsedDays.length + index}`,
                  date: getVal(['День', 'date', 'day', 'дата']) || `Day ${index + 1}`,
                  month: getVal(['Месяц', 'month', 'месяц']) || 'Calendar',
                  idea: idea,
                  phrase: getVal(['Фраза', 'phrase', 'text', 'фраза', 'цитата']),
                  prompt: idea,
                  status: 'idle'
                };
              });
              allParsedDays = [...allParsedDays, ...parsed];
              resolve(null);
            }
          });
        });
      } catch (error) {
        toast.error(`Failed to fetch tab: ${url}`);
      }
    }

    if (allParsedDays.length > 0) {
      setDays(prevDays => {
        // Create a map of existing days by Month + Date
        const existingDaysMap = new Map(
          prevDays.map(d => [`${d.month}-${d.date}`, d])
        );

        return allParsedDays.map((newDay, idx) => {
          const key = `${newDay.month}-${newDay.date}`;
          const existing = existingDaysMap.get(key);
          
          if (existing) {
            // Preserve the existing day's generated content (imageUrl, status, etc.)
            // but update the text fields from the sheet in case they were edited
            const updatedDay: CalendarDay = {
              ...(existing as CalendarDay),
              idea: newDay.idea,
              phrase: newDay.phrase,
            };
            return updatedDay;
          }
          // For truly new days, ensure a unique ID
          return { ...newDay, id: `day-${Date.now()}-${idx}` };
        });
      });
      
      setActiveTab('preview');
      toast.dismiss();
      toast.success(`Data synced. Total days: ${allParsedDays.length}`);
      setCurrentStep('style');
    } else {
      toast.dismiss();
      toast.error('No data found in any of the URLs.');
    }
  };

  const handleDiscoverStyles = async () => {
    setIsSearchingStyles(true);
    toast.loading('Searching for new artistic trends...', { id: 'discover-styles' });
    try {
      const styles = await discoverNewStyles();
      
      // Generate preview images for each style
      const stylesWithPreviews = await Promise.all(styles.map(async (s, i) => {
        try {
          // Use a simple prompt for the preview
          const previewPrompt = `A clean minimalist vector illustration of a single elegant flower, ${s.stylePrompt}. White background.`;
          const previewUrl = await generateCalendarImage(previewPrompt);
          return {
            ...s,
            id: Math.random().toString(36).substr(2, 9),
            previewUrl
          };
        } catch (e) {
          return {
            ...s,
            id: Math.random().toString(36).substr(2, 9)
          };
        }
      }));

      setDiscoveredStyles(stylesWithPreviews);
      toast.success('Found 4 new styles!', { id: 'discover-styles' });
    } catch (error) {
      toast.error('Failed to discover styles', { id: 'discover-styles' });
    } finally {
      setIsSearchingStyles(false);
    }
  };

  const learnStyle = (style: typeof discoveredStyles[0]) => {
    if (learnedStyles.some(s => s.name === style.name)) {
      toast.info('System already knows this style');
      return;
    }
    const newStyle = { id: style.id, name: style.name, stylePrompt: style.stylePrompt };
    setLearnedStyles(prev => [...prev, newStyle]);
    
    toast.success(`System trained on: ${style.name}`, {
      icon: <GraduationCap className="w-4 h-4 text-primary" />,
      description: "This style will now influence your calendar generation."
    });
  };

  const handleMoodboardUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    if (files.length === 0) return;

    const newImages: typeof moodboardImages = [];
    const toastId = toast.loading(`Optimizing ${files.length} images...`);
    
    try {
      for (const file of files) {
        if (!file.type.startsWith('image/')) {
          toast.error(`${file.name} is not an image`);
          continue;
        }

        const { data, mimeType } = await resizeImage(file, 1024); // Resize to 1024px max
        newImages.push({
          id: Math.random().toString(36).substring(7),
          data,
          mimeType,
          preview: `data:${mimeType};base64,${data}`
        });
      }

      setMoodboardImages(prev => [...prev, ...newImages]);
      toast.success('Images optimized and added!', { id: toastId });
    } catch (error) {
      console.error('Error uploading images:', error);
      toast.error('Failed to process images', { id: toastId });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const analyzeMoodboardAction = async () => {
    if (moodboardImages.length === 0) return;
    setIsAnalyzingMoodboard(true);
    const toastId = toast.loading('Analyzing moodboard style...');
    
    try {
      // The analyzeMoodboard function now handles parallel processing internally
      const styles = await analyzeMoodboard(moodboardImages.map(img => ({ data: img.data, mimeType: img.mimeType })));
      
      setMoodboardImages(prev => prev.map((img, i) => ({
        ...img,
        stylePrompt: styles[i] || styles[0]
      })));
      
      // Combine analyzed style with learned styles for "training" effect
      const combinedLearnedStyle = learnedStyles.map(s => s.stylePrompt).join('. ');
      const finalStyle = styles[0] + (combinedLearnedStyle ? '. ' + combinedLearnedStyle : '');
      
      setMoodboardStyle(finalStyle);
      
      toast.success('Moodboard analyzed! System training complete.', { id: toastId });
      setCurrentStep('generate');
    } catch (error: any) {
      toast.error(error.message || 'Failed to analyze moodboard', { id: toastId });
    } finally {
      setIsAnalyzingMoodboard(false);
    }
  };

  const generateBatch = async () => {
    console.log('Starting generation batch. Total days:', days.length);
    if (isGeneratingRef.current) return;
    
    const idleDays = days.filter(d => d.status === 'idle' || d.status === 'error');
    console.log('Idle days to process:', idleDays.length);

    if (idleDays.length === 0) {
      toast.info('No new days to generate. All items are already completed.');
      return;
    }

    setTotalToProcess(idleDays.length);
    toast.loading(`Starting generation for ${idleDays.length} days...`, { id: 'batch-gen' });
    isGeneratingRef.current = true;
    setIsGenerating(true);
    abortControllerRef.current = new AbortController();
    
    try {
      let completedCount = days.filter(d => d.status === 'completed').length;
      toast.success('Generation in progress', { id: 'batch-gen' });

      for (let i = 0; i < idleDays.length; i++) {
        const day = idleDays[i];
        if (abortControllerRef.current?.signal.aborted) break;
        setCurrentProcessingIndex(i + 1);

        // 1. Enhance Prompt
        setDays(prev => prev.map(d => d.id === day.id ? { ...d, status: 'enhancing' } : d));
        try {
          // Use selected style if available, otherwise cycle through moodboard images for variety
          let refImgObj = null;
          if (day.selectedStyleId) {
            refImgObj = moodboardImages.find(img => img.id === day.selectedStyleId) || null;
          }
          
          if (!refImgObj && moodboardImages.length > 0) {
            refImgObj = moodboardImages[i % moodboardImages.length];
          }

          const refImgPreview = refImgObj?.preview;
          const refImgData = refImgObj?.data;
          const specificStylePrompt = refImgObj?.stylePrompt;

          const { enhancedPrompt: finalPrompt, typographyPlan } = await enhancePrompt(
            day.idea, 
            day.phrase, 
            i, 
            moodboardStyle || undefined, 
            palette || undefined, 
            refImgData,
            specificStylePrompt
          );
          setDays(prev => prev.map(d => d.id === day.id ? { ...d, enhancedPrompt: finalPrompt, typographyPlan, referenceImage: refImgPreview } : d));
          
          // 2. Generate Image
          setDays(prev => prev.map(d => d.id === day.id ? { ...d, status: 'generating' } : d));
          let imageUrl;
          let retryCount = 0;
          const maxRetries = 2;

          while (retryCount <= maxRetries) {
            try {
              imageUrl = await generateCalendarImage(finalPrompt, 'gemini-3.1-flash-image-preview');
              break; // Success!
            } catch (e: any) {
              if (e.message?.includes('spending cap') || e.status === 429) {
                throw e; // Don't retry on billing errors
              }
              if (retryCount < maxRetries) {
                retryCount++;
                await new Promise(resolve => setTimeout(resolve, 2000 * retryCount));
                continue;
              }
              console.warn('Generation with enhanced prompt failed, trying original idea...', e);
              try {
                imageUrl = await generateCalendarImage(day.idea, 'gemini-3.1-flash-image-preview');
                break;
              } catch (innerE) {
                throw innerE;
              }
            }
          }
          setDays(prev => prev.map(d => d.id === day.id ? { ...d, status: 'completed', imageUrl } : d));
          completedCount++;
          setProgress(Math.round((completedCount / days.length) * 100));

          // Force save after each day in batch
          const currentDays = days.map(d => {
            if (d.id === day.id) return { ...d, status: 'completed', imageUrl };
            return d;
          });
          storage.saveState('calendula_days', currentDays);
        } catch (error: any) {
          if (error.message?.includes("Requested entity was not found")) {
            setHasApiKey(false);
            toast.error("API Key error. Please select your key again.");
          }
          setDays(prev => prev.map(d => d.id === day.id ? { ...d, status: 'error', error: error.message } : d));
        }
        
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    } finally {
      isGeneratingRef.current = false;
      setIsGenerating(false);
      setCurrentProcessingIndex(null);
      setTotalToProcess(0);
    }

    if (!abortControllerRef.current?.signal.aborted) {
      toast.success('Generation complete! Copy the Figma script to build your file.');
      setCurrentStep('export');
    }
  };

  const regenerateDay = async (dayId: string) => {
    const day = days.find(d => d.id === dayId);
    if (!day || isGeneratingRef.current) return;

    isGeneratingRef.current = true;
    setIsGenerating(true);
    setDays(prev => prev.map(d => d.id === dayId ? { ...d, status: 'enhancing', error: undefined } : d));
    
    try {
      // 1. Enhance Prompt
      const dayIndex = days.findIndex(d => d.id === dayId);
      
      // Use selected style if available, otherwise cycle through moodboard images for variety
      let refImgObj = null;
      if (day.selectedStyleId) {
        refImgObj = moodboardImages.find(img => img.id === day.selectedStyleId) || null;
      }
      
      if (!refImgObj && moodboardImages.length > 0) {
        refImgObj = moodboardImages[dayIndex % moodboardImages.length];
      }

      const refImgPreview = refImgObj?.preview;
      const refImgData = refImgObj?.data;
      const specificStylePrompt = refImgObj?.stylePrompt;

      const { enhancedPrompt: finalPrompt, typographyPlan } = await enhancePrompt(
        day.idea, 
        day.phrase, 
        dayIndex, 
        moodboardStyle || undefined, 
        palette || undefined, 
        refImgData,
        specificStylePrompt
      );
      setDays(prev => prev.map(d => d.id === dayId ? { ...d, enhancedPrompt: finalPrompt, typographyPlan, referenceImage: refImgPreview, status: 'generating' } : d));

      // 2. Generate Image
      let imageUrl;
      try {
        imageUrl = await generateCalendarImage(finalPrompt, 'gemini-3.1-flash-image-preview');
      } catch (e) {
        console.warn('Generation with enhanced prompt failed, trying original idea...', e);
        imageUrl = await generateCalendarImage(day.idea, 'gemini-3.1-flash-image-preview');
      }
      
      setDays(prev => prev.map(d => d.id === dayId ? { ...d, status: 'completed', imageUrl } : d));
      
      // Force save after each day
      const updatedDays = days.map(d => d.id === dayId ? { ...d, status: 'completed', imageUrl } : d);
      storage.saveState('calendula_days', updatedDays);
      
      toast.success(`Day ${day.date} regenerated!`);
    } catch (error: any) {
      setDays(prev => prev.map(d => d.id === dayId ? { ...d, status: 'error', error: error.message } : d));
      toast.error(`Failed to regenerate: ${error.message}`);
    } finally {
      isGeneratingRef.current = false;
      setIsGenerating(false);
    }
  };

  const updateDayStyle = (dayId: string, styleId: string) => {
    setDays(prev => prev.map(d => d.id === dayId ? { ...d, selectedStyleId: styleId } : d));
    toast.success('Style selected for this day');
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-8 space-y-12 pb-32">
      <header className="space-y-6 sticky top-0 z-50 glass-panel p-6 -mx-6 sm:-mx-8 sm:rounded-b-[32px] shadow-xl">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
              <Sparkles className="w-6 h-6 text-primary" />
            </div>
            <div>
              <h1 className="text-2xl font-bold gemini-gradient tracking-tight">Calendula AI</h1>
              <p className="text-xs text-on-surface-variant font-medium">Material Edition • Step {['data', 'style', 'generate', 'export'].indexOf(currentStep) + 1} of 4</p>
            </div>
          </div>
          
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-surface-variant/30 rounded-full p-1 mr-2 border border-outline/10">
              {['data', 'style', 'generate', 'export'].map((step, idx) => {
                const isActive = currentStep === step;
                const isCompleted = ['data', 'style', 'generate', 'export'].indexOf(currentStep) > idx;
                return (
                  <button
                    key={step}
                    onClick={() => !isGenerating && setCurrentStep(step as any)}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                      isActive ? 'bg-primary text-on-primary shadow-lg scale-110' : 
                      isCompleted ? 'bg-primary/20 text-primary' : 'text-on-surface-variant/40'
                    }`}
                    disabled={isGenerating}
                  >
                    {isCompleted ? <CheckCircle2 className="w-4 h-4" /> : <span className="text-xs font-bold">{idx + 1}</span>}
                  </button>
                );
              })}
            </div>

            <Button 
              variant="outline" 
              size="sm"
              onClick={handleSelectKey}
              className={`gap-2 rounded-full border-outline/30 ${!hasApiKey ? 'border-primary/50 text-primary bg-primary/5' : 'text-on-surface'}`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              {hasApiKey ? "API Key" : "Select Key"}
            </Button>
            
            {isSupabaseConfigured && (
              <Button
                variant="outline"
                size="sm"
                onClick={saveToCloud}
                disabled={isSyncingWithCloud}
                className="gap-2 rounded-full border-outline/30 text-primary hover:bg-primary/5"
              >
                {isSyncingWithCloud ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                {lastSyncedAt ? `Synced ${lastSyncedAt}` : "Cloud Sync"}
              </Button>
            )}

            <motion.div 
              key={`learned-styles-${learnedStyles.length}`}
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="flex items-center gap-2 px-3 py-1.5 bg-primary/10 rounded-full border border-primary/20 shadow-sm"
            >
              <Brain className={`w-3.5 h-3.5 text-primary ${learnedStyles.length > 0 ? 'animate-pulse' : ''}`} />
              <span className="text-[10px] font-bold uppercase tracking-widest text-primary">
                Trained Styles: {learnedStyles.length}
              </span>
              {learnedStyles.length > 0 && (
                <button 
                  onClick={() => {
                    setLearnedStyles([]);
                    toast.info('System knowledge reset');
                  }}
                  className="ml-1 p-0.5 hover:bg-primary/20 rounded-full transition-colors"
                  title="Reset Knowledge"
                >
                  <RefreshCw className="w-2.5 h-2.5 text-primary/60" />
                </button>
              )}
            </motion.div>

            <Button
              variant={confirmClear ? "destructive" : "outline"}
              size="sm"
              onClick={confirmClear ? clearAllData : () => setConfirmClear(true)}
              onMouseLeave={() => setConfirmClear(false)}
              className="gap-2 rounded-full border-outline/30 text-on-surface hover:bg-surface-variant"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {confirmClear ? "Confirm Clear?" : "Clear"}
            </Button>

            <Button 
              variant="outline" 
              size="icon"
              onClick={() => setShowTypographyOverlay(!showTypographyOverlay)}
              className={`w-9 h-9 rounded-full border-outline/30 ${showTypographyOverlay ? 'bg-primary/20 border-primary/50 text-primary' : 'text-on-surface-variant hover:bg-surface-variant'}`}
              title={showTypographyOverlay ? "Hide Typography Overlay" : "Show Typography Overlay"}
            >
              <Palette className="w-4 h-4" />
            </Button>
            {days.length > 0 && currentStep === 'generate' && (
              <div className="flex gap-2">
                <Button 
                  variant={confirmRegenAll ? "destructive" : "outline"} 
                  size="sm"
                  onClick={confirmRegenAll ? regenerateAll : () => setConfirmRegenAll(true)}
                  onMouseLeave={() => setConfirmRegenAll(false)}
                  disabled={isGenerating}
                  className="gap-2 rounded-full border-outline/30 text-on-surface hover:bg-surface-variant"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${confirmRegenAll ? 'animate-spin' : ''}`} />
                  {confirmRegenAll ? "Confirm Reset?" : "Regenerate All"}
                </Button>
                <Button 
                  variant={isGenerating ? "destructive" : "default"} 
                  size="sm"
                  onClick={isGenerating ? () => abortControllerRef.current?.abort() : generateBatch}
                  className="gap-2 rounded-full shadow-lg shadow-primary/20 px-6"
                >
                  {isGenerating ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isGenerating ? "Stop" : "Start Generation"}
                </Button>
              </div>
            )}
          </div>
        </div>

        {days.length > 0 && (
          <div className="space-y-2">
            <div className="flex justify-between items-center text-[10px] font-bold tracking-widest text-on-surface-variant uppercase">
              <div className="flex items-center gap-2">
                <span>Generation Progress</span>
                {isGenerating && (
                  <motion.span 
                    animate={{ opacity: [0.4, 1, 0.4] }} 
                    transition={{ duration: 1.5, repeat: Infinity }}
                    className="text-primary flex items-center gap-1"
                  >
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    {currentProcessingIndex ? `Processing ${currentProcessingIndex} of ${totalToProcess}...` : 'Starting...'}
                  </motion.span>
                )}
              </div>
              <span>{progress}%</span>
            </div>
            <div className="relative">
              <Progress value={progress} className="h-2 bg-surface-variant overflow-hidden" />
              {isGenerating && (
                <motion.div 
                  initial={{ x: '-100%' }}
                  animate={{ x: '100%' }}
                  transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
                  className="absolute inset-0 bg-gradient-to-r from-transparent via-primary/20 to-transparent w-1/2"
                />
              )}
            </div>
          </div>
        )}
      </header>

      <div className="space-y-12">
        <AnimatePresence mode="wait">
          {currentStep === 'data' && (
            <motion.section 
              key="data"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <div className="flex items-center gap-3 text-on-surface-variant">
                <Badge variant="outline" className="rounded-full w-8 h-8 p-0 flex items-center justify-center font-bold border-outline/30 text-primary">1</Badge>
                <h2 className="text-sm font-bold uppercase tracking-[0.2em]">Data Source</h2>
              </div>
              <Card className="material-card overflow-hidden">
                <CardHeader className="border-b border-outline/10 bg-surface-variant/20">
                  <CardTitle className="text-lg">Connect your Table Tabs</CardTitle>
                  <CardDescription className="text-on-surface-variant">Add URLs for each month's tab from your Google Sheet.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 pt-6">
                  {urls.map((url, index) => (
                    <div key={index} className="flex gap-2">
                      <div className="relative flex-1">
                        <LinkIcon className="absolute left-3 top-3 w-4 h-4 text-on-surface-variant/50" />
                        <Input 
                          placeholder="https://docs.google.com/spreadsheets/d/.../edit#gid=..." 
                          className="pl-10 bg-surface-variant/30 border-outline/20 rounded-xl focus:ring-primary/30"
                          value={url}
                          onChange={(e) => {
                            const newUrls = [...urls];
                            newUrls[index] = e.target.value;
                            setUrls(newUrls);
                          }}
                        />
                      </div>
                      {urls.length > 1 && (
                        <Button variant="ghost" size="icon" onClick={() => setUrls(urls.filter((_, i) => i !== index))} className="rounded-full hover:bg-destructive/10 hover:text-destructive">
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                  <div className="flex justify-between items-center pt-2">
                    <Button variant="outline" size="sm" onClick={() => setUrls([...urls, ''])} className="gap-2 rounded-full border-outline/30">
                      <Plus className="w-4 h-4" /> Add Month Tab
                    </Button>
                    <div className="flex gap-2">
                      {days.length > 0 && (
                        <Button variant="ghost" onClick={() => setCurrentStep('style')} className="rounded-full">Skip to Style</Button>
                      )}
                      <Button onClick={fetchAllUrls} className="rounded-full bg-secondary text-on-secondary hover:opacity-90 px-6">Fetch All Data</Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.section>
          )}

          {currentStep === 'style' && (
            <motion.section 
              key="style"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <div className="flex items-center justify-between gap-3 text-on-surface-variant">
                <div className="flex items-center gap-3">
                  <Badge variant="outline" className="rounded-full w-8 h-8 p-0 flex items-center justify-center font-bold border-outline/30 text-primary">2</Badge>
                  <h2 className="text-sm font-bold uppercase tracking-[0.2em]">Moodboard Style</h2>
                </div>
              </div>
              <Card className="material-card overflow-hidden">
                <CardHeader className="border-b border-outline/10 bg-surface-variant/20">
                  <CardTitle className="text-lg">Define Visual Style</CardTitle>
                  <CardDescription className="text-on-surface-variant">Upload images to "teach" the AI your preferred aesthetic.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6 pt-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {moodboardImages.map((img) => (
                      <div key={img.id} className="space-y-2 group">
                        <div className="relative aspect-square rounded-[20px] overflow-hidden border border-outline/20 bg-surface-variant/30">
                          <img src={img.preview} alt="Moodboard" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" referrerPolicy="no-referrer" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                          <button 
                            onClick={() => setMoodboardImages(prev => prev.filter(i => i.id !== img.id))}
                            className="absolute top-2 right-2 p-1.5 bg-destructive/80 text-white rounded-full opacity-0 group-hover:opacity-100 transition-all scale-75 group-hover:scale-100"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        {img.stylePrompt && (
                          <div className="p-3 bg-surface-variant/20 rounded-xl border border-outline/10 text-[10px] text-on-surface-variant leading-tight italic">
                            <span className="font-bold text-primary block mb-1 uppercase tracking-wider">Style Prompt:</span>
                            {img.stylePrompt}
                          </div>
                        )}
                      </div>
                    ))}
                    <button 
                      onClick={() => fileInputRef.current?.click()}
                      className="aspect-square rounded-[20px] border-2 border-dashed border-outline/30 flex flex-col items-center justify-center gap-3 text-on-surface-variant hover:border-primary/50 hover:bg-primary/5 transition-all group"
                    >
                      <div className="w-12 h-12 rounded-full bg-surface-variant flex items-center justify-center group-hover:bg-primary/10 group-hover:text-primary transition-colors">
                        <Plus className="w-6 h-6" />
                      </div>
                      <span className="text-xs font-bold uppercase tracking-widest">Add Image</span>
                    </button>
                    <input 
                      type="file" 
                      ref={fileInputRef} 
                      className="hidden" 
                      multiple 
                      accept="image/*" 
                      onChange={handleMoodboardUpload} 
                    />
                  </div>

                  <div className="flex flex-col gap-6 pt-6 border-t border-outline/10">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="space-y-1">
                          <h4 className="text-sm font-bold text-on-surface">Discover New Trends</h4>
                          <p className="text-xs text-on-surface-variant">Search the web for fresh artistic directions to train the system.</p>
                        </div>
                        <Button 
                          onClick={handleDiscoverStyles} 
                          disabled={isSearchingStyles}
                          variant="outline"
                          className="rounded-full gap-2 border-primary/20 hover:bg-primary/5"
                        >
                          {isSearchingStyles ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                          Find Styles
                        </Button>
                      </div>

                      {discoveredStyles.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                          {discoveredStyles.map((style) => (
                            <Card key={style.id} className="overflow-hidden border-outline/10 bg-surface-variant/10 group">
                              <div className="aspect-square relative bg-surface-variant/30">
                                {style.previewUrl ? (
                                  <img src={style.previewUrl} alt={style.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <ImageIcon className="w-8 h-8 opacity-20" />
                                  </div>
                                )}
                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center p-4">
                                  {learnedStyles.some(s => s.name === style.name) ? (
                                    <Badge className="rounded-full gap-2 bg-green-500/90 text-white border-none py-1.5 px-4">
                                      <CheckCircle2 className="w-4 h-4" />
                                      Learned
                                    </Badge>
                                  ) : (
                                    <Button 
                                      size="sm" 
                                      onClick={() => learnStyle(style)}
                                      className="rounded-full gap-2 bg-white text-black hover:bg-white/90 font-bold"
                                    >
                                      <GraduationCap className="w-4 h-4" />
                                      Train System
                                    </Button>
                                  )}
                                </div>
                              </div>
                              <div className="p-3 space-y-1">
                                <h5 className="text-[10px] font-bold uppercase tracking-wider text-primary truncate">{style.name}</h5>
                                <p className="text-[9px] text-on-surface-variant line-clamp-2 leading-tight">{style.description}</p>
                              </div>
                            </Card>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pt-6 border-t border-outline/10">
                      <div className="space-y-1">
                        <h4 className="text-sm font-bold text-on-surface">Style Analysis</h4>
                        <p className="text-xs text-on-surface-variant">
                          {moodboardStyle ? "Style captured and ready to apply." : "Analyze your moodboard to extract the artistic style."}
                        </p>
                      </div>
                      <div className="flex gap-2 w-full sm:w-auto">
                        <Button variant="ghost" onClick={() => setCurrentStep('data')} className="rounded-full gap-2">
                          <ChevronLeft className="w-4 h-4" /> Back
                        </Button>
                        <Button 
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setMoodboardImages([]);
                            setMoodboardStyle(null);
                            toast.info('Moodboard cleared');
                          }}
                          className="gap-2 rounded-full border-outline/30 text-on-surface-variant flex-1 sm:flex-none"
                        >
                          <Trash2 className="w-4 h-4" />
                          Clear
                        </Button>
                        <Button 
                          size="sm"
                          onClick={analyzeMoodboardAction} 
                          disabled={isAnalyzingMoodboard}
                          className="gap-2 rounded-full bg-primary text-on-primary hover:opacity-90 px-6 flex-1 sm:flex-none"
                        >
                          {isAnalyzingMoodboard ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                          {moodboardStyle ? "Update Analysis" : "Analyze Style"}
                        </Button>
                        {moodboardStyle && (
                          <Button onClick={() => setCurrentStep('generate')} className="rounded-full gap-2 bg-secondary text-on-secondary">
                            Next <ChevronRight className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                    
                    {moodboardStyle && (
                      <div className="p-4 bg-primary/5 rounded-2xl border border-primary/20 text-xs text-on-surface leading-relaxed italic relative group">
                        <div className="absolute -top-2 -left-2 bg-primary text-on-primary text-[8px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider shadow-lg">
                          Active Style
                        </div>
                        "{moodboardStyle}"
                      </div>
                    )}

                    <div className="pt-6 border-t border-outline/10 space-y-4">
                      <div className="flex items-center gap-2">
                        <Palette className="w-4 h-4 text-primary" />
                        <Label className="text-sm font-bold text-on-surface">Color Palette (Optional)</Label>
                      </div>
                      <Input 
                        placeholder="e.g. Deep blues, gold accents, and cream background" 
                        value={palette}
                        onChange={(e) => setPalette(e.target.value)}
                        className="bg-surface-variant/30 border-outline/20 rounded-xl"
                      />
                      <p className="text-[10px] text-on-surface-variant font-medium">
                        This palette will be applied to all future generations and regenerations.
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.section>
          )}

          {currentStep === 'generate' && (
            <motion.section 
              key="generate"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 text-on-surface-variant">
                  <Badge variant="outline" className="rounded-full w-8 h-8 p-0 flex items-center justify-center font-bold border-outline/30 text-primary">3</Badge>
                  <h2 className="text-sm font-bold uppercase tracking-[0.2em]">Generation Hub</h2>
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setCurrentStep('style')} className="rounded-full gap-2">
                    <ChevronLeft className="w-4 h-4" /> Back to Style
                  </Button>
                  {days.some(d => d.status === 'completed') && (
                    <Button onClick={() => setCurrentStep('export')} className="rounded-full gap-2 bg-secondary text-on-secondary">
                      Export <ChevronRight className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              </div>
              <ScrollArea className="h-[800px] rounded-[32px] border border-outline/10 p-8 bg-surface-variant/5">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                  <AnimatePresence mode="popLayout">
                    {days.map((day) => (
                      <motion.div key={day.id} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
                        <Card className="material-card overflow-hidden group">
                          <div className="aspect-[2/3] bg-surface-variant/30 relative overflow-hidden">
                            {day.imageUrl ? (
                              <img src={day.imageUrl} alt={day.date} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110" referrerPolicy="no-referrer" />
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
                                {day.status === 'enhancing' && <Sparkles className="w-12 h-12 text-primary animate-pulse mb-4" />}
                                {day.status === 'generating' && <ImageIcon className="w-12 h-12 text-on-surface-variant/40 animate-bounce mb-4" />}
                                {day.status === 'error' && <AlertCircle className="w-12 h-12 text-destructive mb-4" />}
                                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant">{day.status}</p>
                                {day.status === 'enhancing' && <p className="text-[10px] text-on-surface-variant/60 mt-2 italic">Improving prompt...</p>}
                              </div>
                            )}
                            
                            {/* Overlays for visualization */}
                            <div className="absolute inset-0 flex items-center justify-center p-8 pointer-events-none">
                              {day.typographyPlan && showTypographyOverlay && (
                                <div className={`w-full flex flex-col ${
                                  day.typographyPlan.alignment === 'left' ? 'items-start text-left' :
                                  day.typographyPlan.alignment === 'right' ? 'items-end text-right' :
                                  'items-center text-center'
                                }`}>
                                  {day.typographyPlan.parts.map((part, i) => (
                                    <span 
                                      key={i} 
                                      className={`block leading-tight ${
                                        part.type === 'accent' ? 'text-xl font-black uppercase tracking-tighter text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]' :
                                        part.type === 'small' ? 'text-[9px] font-bold uppercase tracking-[0.2em] text-white/80' :
                                        'text-sm font-medium text-white/90'
                                      }`}
                                    >
                                      {part.text}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            
                            <div className="absolute bottom-0 left-0 w-full h-[6.25%] border-t border-dashed border-white/20 bg-black/20 flex items-center justify-center">
                              <span className="text-[8px] font-bold text-white/30 tracking-widest uppercase">Bottom Margin</span>
                            </div>

                            <div className="absolute top-4 right-4 flex flex-col gap-2">
                              {day.referenceImage && (
                                <div className="w-14 h-14 rounded-xl border-2 border-white/20 shadow-2xl overflow-hidden group/ref relative">
                                  <img src={day.referenceImage} alt="Ref" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover/ref:opacity-100 transition-opacity">
                                    <span className="text-[8px] font-bold text-white uppercase tracking-tighter">REF</span>
                                  </div>
                                </div>
                              )}
                              {day.status === 'completed' && (
                                <Button 
                                  variant="secondary" 
                                  size="icon" 
                                  className="w-9 h-9 rounded-full shadow-xl bg-surface/90 backdrop-blur-md border border-outline/20 text-on-surface hover:bg-surface"
                                  onClick={() => regenerateDay(day.id)}
                                  disabled={isGenerating}
                                >
                                  <RefreshCw className={`w-4 h-4 ${day.status === 'generating' ? 'animate-spin' : ''}`} />
                                </Button>
                              )}
                              {day.status === 'completed' && (
                                <div className="bg-emerald-500 text-white p-1.5 rounded-full shadow-lg shadow-emerald-500/20">
                                  <CheckCircle2 className="w-4 h-4" />
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="p-6 bg-surface">
                            <div className="flex justify-between items-start mb-3">
                              <div>
                                <h3 className="text-2xl font-black leading-none text-on-surface">{day.date}</h3>
                                <p className="text-[10px] font-bold text-primary uppercase mt-1 tracking-widest">{day.month}</p>
                              </div>
                              <Badge variant="outline" className="text-[10px] font-mono border-outline/30 text-on-surface-variant">#{day.id.split('-')[1]}</Badge>
                            </div>
                            <p className="text-xs text-on-surface-variant line-clamp-2 leading-relaxed italic">"{day.phrase}"</p>
                            
                            {moodboardImages.length > 0 && (
                              <div className="mt-5 pt-5 border-t border-outline/10">
                                <p className="text-[10px] font-bold text-on-surface-variant uppercase tracking-widest mb-3">Style Reference</p>
                                <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
                                  {moodboardImages.map((img) => (
                                    <button
                                      key={img.id}
                                      onClick={() => updateDayStyle(day.id, img.id)}
                                      className={`relative flex-shrink-0 w-12 h-12 rounded-xl overflow-hidden border-2 transition-all ${
                                        day.selectedStyleId === img.id ? 'border-primary ring-4 ring-primary/10' : 'border-transparent hover:border-outline/50'
                                      }`}
                                    >
                                      <img src={img.preview} alt="Style" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                      {day.selectedStyleId === img.id && (
                                        <div className="absolute inset-0 bg-primary/10 flex items-center justify-center">
                                          <CheckCircle2 className="w-5 h-5 text-primary" />
                                        </div>
                                      )}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            {day.enhancedPrompt && (
                              <div className="mt-4 pt-4 border-t border-outline/10">
                                <p className="text-[10px] font-bold text-primary uppercase tracking-widest mb-2">AI Enhancement</p>
                                <p className="text-[10px] text-on-surface-variant line-clamp-2 leading-tight italic">{day.enhancedPrompt}</p>
                              </div>
                            )}
                          </div>
                        </Card>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              </ScrollArea>
            </motion.section>
          )}

          {currentStep === 'export' && (
            <motion.section 
              key="export"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 text-on-surface-variant">
                  <Badge variant="outline" className="rounded-full w-8 h-8 p-0 flex items-center justify-center font-bold border-outline/30 text-primary">4</Badge>
                  <h2 className="text-sm font-bold uppercase tracking-[0.2em]">Figma Automation</h2>
                </div>
                <Button variant="ghost" onClick={() => setCurrentStep('generate')} className="rounded-full gap-2">
                  <ChevronLeft className="w-4 h-4" /> Back to Hub
                </Button>
              </div>
              <Card className="bg-surface rounded-[32px] border border-primary/20 shadow-2xl shadow-primary/5 overflow-hidden">
                <CardHeader className="bg-primary/5 border-b border-primary/10">
                  <CardTitle className="text-primary flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                      <ExternalLink className="w-5 h-5" />
                    </div>
                    Figma Automation Guide
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-6 pt-6 text-on-surface">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div className="space-y-4">
                      <h4 className="font-bold text-primary uppercase text-[10px] tracking-[0.2em]">Instructions</h4>
                      <ol className="space-y-3">
                        {[
                          "Copy the script using the button below.",
                          "In Figma, open the console (Alt+Cmd+I).",
                          "Paste and press Enter.",
                          "Wait for frames (1250x1960px) to be created."
                        ].map((step, i) => (
                          <li key={i} className="flex gap-3 text-sm">
                            <span className="flex-shrink-0 w-5 h-5 rounded-full bg-primary/10 text-primary text-[10px] flex items-center justify-center font-bold">{i+1}</span>
                            <span className="opacity-90">{step}</span>
                          </li>
                        ))}
                      </ol>
                      <Button 
                        onClick={() => { 
                          const completedDays = days.filter(d => d.status === 'completed');
                          if (completedDays.length === 0) {
                            toast.error('No completed days to export! Generate some images first.');
                            return;
                          }
                          const script = generateFigmaScript(completedDays);
                          copyToClipboard(script);
                        }} 
                        className="w-full gap-2 rounded-full bg-primary text-on-primary"
                      >
                        <Copy className="w-4 h-4" /> Copy Figma Script
                      </Button>

                      <div className="space-y-2">
                        <Label className="text-[10px] uppercase tracking-widest text-on-surface-variant">Manual Copy Fallback</Label>
                        <textarea 
                          readOnly
                          value={days.filter(d => d.status === 'completed').length > 0 ? generateFigmaScript(days.filter(d => d.status === 'completed')) : 'Generate images first to see the script...'}
                          className="w-full h-32 bg-surface-variant/20 rounded-2xl p-4 text-[10px] font-mono border border-outline/10 focus:outline-none focus:border-primary/30 transition-colors resize-none"
                          onClick={(e) => (e.target as HTMLTextAreaElement).select()}
                        />
                        <p className="text-[10px] text-on-surface-variant italic">Click to select all, then Ctrl+C / Cmd+C</p>
                      </div>
                    </div>
                    <div className="space-y-4">
                      <h4 className="font-bold text-primary uppercase text-[10px] tracking-[0.2em]">Layout Details</h4>
                      <ul className="space-y-3">
                        {[
                          "Sections created per month.",
                          "Illustrations on bottom layer.",
                          "Text in top safe zone.",
                          "Date at bottom margin."
                        ].map((detail, i) => (
                          <li key={i} className="flex gap-3 text-sm">
                            <CheckCircle2 className="w-4 h-4 text-primary/60 mt-0.5" />
                            <span className="opacity-80">{detail}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
