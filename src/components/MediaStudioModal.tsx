import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  Image as ImageIcon,
  Search,
  Link as LinkIcon,
  Check,
  Trash2,
} from 'lucide-react';
import { CURATED_IMAGES, FlatCuratedImage } from '../utils/imageDatabase';

interface MediaStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectImage: (imageUrl: string, altText?: string, caption?: string) => void;
  currentArticleTitle?: string;
  targetProductName?: string;
}

export const MediaStudioModal: React.FC<MediaStudioModalProps> = ({
  isOpen,
  onClose,
  onSelectImage,
  currentArticleTitle,
  targetProductName,
}) => {
  const [activeTab, setActiveTab] = useState<'upload' | 'unsplash' | 'custom'>('upload');

  const [dragActive, setDragActive] = useState(false);
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [uploadedFileSize, setUploadedFileSize] = useState<string>('');
  const [imageCaption, setImageCaption] = useState<string>('');
  const [imageAlt, setImageAlt] = useState<string>(targetProductName || currentArticleTitle || 'Editorial photo');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [urlPreviewValid, setUrlPreviewValid] = useState<boolean | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setImageAlt(targetProductName || currentArticleTitle || 'Editorial photo');
      setUploadError(null);
    }
  }, [isOpen, targetProductName, currentArticleTitle]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleFileProcess = (file: File) => {
    setUploadError(null);
    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a valid image file (PNG, JPG, WebP, SVG).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError('Image exceeds 10 MB. Please choose a smaller file for standalone HTML embedding.');
      return;
    }

    setUploadedFileName(file.name);
    setUploadedFileSize((file.size / 1024).toFixed(1) + ' KB');

    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      setUploadedImage(result);
    };
    reader.onerror = () => {
      setUploadError('Could not read the selected file. Please try another image.');
    };
    reader.readAsDataURL(file);
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileProcess(e.dataTransfer.files[0]);
    }
  };

  const handleApplyUploaded = () => {
    if (!uploadedImage) return;
    onSelectImage(uploadedImage, imageAlt, imageCaption);
    onClose();
  };

  const handleApplyUnsplash = (url: string) => {
    onSelectImage(url, imageAlt || 'Curated Unsplash visual', imageCaption);
    onClose();
  };

  const handleApplyCustomUrl = () => {
    const trimmed = customUrl.trim();
    if (!trimmed) return;
    onSelectImage(trimmed, imageAlt || 'Article image', imageCaption);
    onClose();
  };

  const filteredImages = CURATED_IMAGES.filter((img: FlatCuratedImage) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return img.label.toLowerCase().includes(q) || img.category.toLowerCase().includes(q);
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-studio-title"
    >
      <div
        className="bg-white border border-[#dadce0] rounded-2xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden text-[#202124]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hidden shared file input so both Browse and Replace File always work */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files[0]) {
              handleFileProcess(e.target.files[0]);
              e.target.value = '';
            }
          }}
        />

        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[#e5e7eb] bg-[#f8fafc] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#e8f0fe] text-[#1a73e8] flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="media-studio-title" className="text-base font-semibold text-[#202124]">
                Media Studio
              </h2>
              <p className="text-xs text-[#5f6368] truncate">
                {targetProductName ? (
                  <>
                    Select or upload an image for <strong className="text-[#202124]">{targetProductName}</strong>
                  </>
                ) : (
                  <>Upload local images, pick from the curated library, or paste an external image URL.</>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#5f6368] hover:text-[#202124] hover:bg-[#e5e7eb]/60 rounded-lg transition-colors shrink-0"
            aria-label="Close Media Studio"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex border-b border-[#e5e7eb] px-6 bg-white text-xs font-medium gap-1 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`py-3 px-3.5 flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'upload'
                ? 'border-[#1a73e8] text-[#1a73e8] font-semibold'
                : 'border-transparent text-[#5f6368] hover:text-[#202124]'
            }`}
          >
            <Upload className="w-4 h-4" />
            <span>Upload Photo</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('unsplash')}
            className={`py-3 px-3.5 flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'unsplash'
                ? 'border-[#1a73e8] text-[#1a73e8] font-semibold'
                : 'border-transparent text-[#5f6368] hover:text-[#202124]'
            }`}
          >
            <Search className="w-4 h-4" />
            <span>Curated Library ({CURATED_IMAGES.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('custom')}
            className={`py-3 px-3.5 flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'custom'
                ? 'border-[#1a73e8] text-[#1a73e8] font-semibold'
                : 'border-transparent text-[#5f6368] hover:text-[#202124]'
            }`}
          >
            <LinkIcon className="w-4 h-4" />
            <span>External Image URL</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* TAB 1: UPLOAD */}
          {activeTab === 'upload' && (
            <div className="space-y-4">
              {uploadError && (
                <div className="p-3 bg-[#fce8e6] border border-[#f5c2c0] text-[#c5221f] text-xs rounded-xl flex items-center justify-between gap-2">
                  <span>{uploadError}</span>
                  <button
                    type="button"
                    onClick={() => setUploadError(null)}
                    className="p-1 hover:bg-white/60 rounded-lg transition-colors"
                    aria-label="Dismiss error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {!uploadedImage ? (
                <div
                  onDragEnter={handleDrag}
                  onDragLeave={handleDrag}
                  onDragOver={handleDrag}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-colors ${
                    dragActive
                      ? 'border-[#1a73e8] bg-[#e8f0fe]/60'
                      : 'border-[#dadce0] bg-[#f8fafc] hover:bg-[#f1f5f9] hover:border-[#1a73e8]'
                  }`}
                >
                  <div className="w-12 h-12 mx-auto rounded-xl bg-[#e8f0fe] flex items-center justify-center text-[#1a73e8] mb-3">
                    <Upload className="w-5 h-5" />
                  </div>
                  <h3 className="font-semibold text-sm text-[#202124]">
                    Drag &amp; drop your photo or screenshot here
                  </h3>
                  <p className="text-xs text-[#5f6368] mt-1.5 max-w-md mx-auto leading-relaxed">
                    Supports PNG, JPG, WebP, and SVG. Images encode as Base64 data URLs so they work offline inside your exported standalone HTML file.
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      fileInputRef.current?.click();
                    }}
                    className="mt-4 px-4 py-2 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>Browse Local Files</span>
                  </button>
                </div>
              ) : (
                <div className="bg-[#f8fafc] border border-[#e5e7eb] p-4 rounded-xl flex flex-col md:flex-row gap-5 items-start">
                  <div className="w-full md:w-56 h-40 bg-white rounded-lg overflow-hidden relative shrink-0 border border-[#e5e7eb]">
                    <img
                      src={uploadedImage}
                      alt={imageAlt || 'Uploaded preview'}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 bg-black/70 text-white text-[10px] font-mono rounded">
                      {uploadedFileSize}
                    </span>
                  </div>

                  <div className="flex-1 space-y-3 w-full min-w-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#202124] truncate">{uploadedFileName}</p>
                        <p className="text-xs text-[#137333] font-medium flex items-center gap-1 mt-0.5">
                          <Check className="w-3.5 h-3.5" /> Ready for standalone HTML embedding
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setUploadedImage(null);
                          setUploadedFileName('');
                          setUploadedFileSize('');
                        }}
                        className="text-xs text-[#c5221f] hover:bg-[#fce8e6] px-2 py-1 rounded-lg flex items-center gap-1 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="font-medium text-[#5f6368] block mb-1">
                          Alt Text (SEO &amp; Accessibility)
                        </label>
                        <input
                          type="text"
                          value={imageAlt}
                          onChange={(e) => setImageAlt(e.target.value)}
                          placeholder="Descriptive alt text..."
                          className="w-full px-3 py-2 bg-white border border-[#dadce0] rounded-lg text-xs text-[#202124] focus:outline-none focus:border-[#1a73e8]"
                        />
                      </div>
                      <div>
                        <label className="font-medium text-[#5f6368] block mb-1">
                          Caption (Optional)
                        </label>
                        <input
                          type="text"
                          value={imageCaption}
                          onChange={(e) => setImageCaption(e.target.value)}
                          placeholder="Photo caption..."
                          className="w-full px-3 py-2 bg-white border border-[#dadce0] rounded-lg text-xs text-[#202124] focus:outline-none focus:border-[#1a73e8]"
                        />
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3.5 py-2 bg-white border border-[#dadce0] hover:bg-[#f1f5f9] text-[#202124] rounded-lg text-xs font-medium transition-colors"
                      >
                        Replace File
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyUploaded}
                        className="px-4 py-2 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors"
                      >
                        <Check className="w-4 h-4" />
                        <span>Apply Image</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CURATED LIBRARY */}
          {activeTab === 'unsplash' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#5f6368]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter curated photos (e.g. headphones, coffee, workspace, cast iron, notebook)..."
                    className="w-full pl-9 pr-3 py-2 bg-white border border-[#dadce0] rounded-lg text-xs text-[#202124] placeholder-[#5f6368]/70 focus:outline-none focus:border-[#1a73e8]"
                  />
                </div>
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="px-3 py-2 text-xs font-medium text-[#5f6368] hover:text-[#202124] bg-[#f8fafc] rounded-lg border border-[#dadce0] transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {['Audio', 'Coffee', 'Desk', 'Kitchen', 'Leather', 'Ceramics'].map((chip) => {
                  const active = searchQuery.toLowerCase() === chip.toLowerCase();
                  return (
                    <button
                      type="button"
                      key={chip}
                      onClick={() => setSearchQuery(active ? '' : chip)}
                      className={`px-2.5 py-1 text-xs rounded-lg border transition-colors ${
                        active
                          ? 'bg-[#e8f0fe] text-[#1a73e8] border-[#1a73e8]/30 font-medium'
                          : 'bg-[#f8fafc] hover:bg-[#f1f5f9] text-[#5f6368] hover:text-[#202124] border-[#e5e7eb]'
                      }`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>

              {filteredImages.length === 0 ? (
                <div className="p-8 text-center bg-[#f8fafc] border border-dashed border-[#dadce0] rounded-xl text-xs text-[#5f6368]">
                  No curated photos matched &ldquo;{searchQuery}&rdquo;. Try clearing your filter or uploading a custom image.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[420px] overflow-y-auto pr-1">
                  {filteredImages.map((img: FlatCuratedImage) => (
                    <button
                      type="button"
                      key={img.id}
                      onClick={() => handleApplyUnsplash(img.url)}
                      className="group relative bg-[#f1f5f9] rounded-xl overflow-hidden border border-[#e5e7eb] hover:border-[#1a73e8] cursor-pointer transition-all aspect-[4/3] flex flex-col justify-end text-left"
                    >
                      <img
                        src={img.url}
                        alt={img.label}
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        loading="lazy"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                      <div className="relative p-2.5 text-white">
                        <p className="text-[11px] font-semibold leading-tight truncate">{img.label}</p>
                        <p className="text-[10px] text-white/80 flex items-center justify-between mt-0.5">
                          <span className="truncate">{img.category}</span>
                          <span className="text-[#8ab4f8] font-medium shrink-0 ml-1">Select</span>
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CUSTOM URL */}
          {activeTab === 'custom' && (
            <div className="space-y-4">
              <div className="bg-[#f8fafc] p-4 rounded-xl border border-[#e5e7eb] space-y-3">
                <label className="font-semibold text-xs text-[#202124] block">
                  Direct Image URL (Unsplash, CDN, Storefront)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={customUrl}
                    onChange={(e) => {
                      setCustomUrl(e.target.value);
                      setUrlPreviewValid(null);
                    }}
                    placeholder="https://images.unsplash.com/..."
                    className="flex-1 px-3 py-2 bg-white border border-[#dadce0] rounded-lg text-xs text-[#202124] focus:outline-none focus:border-[#1a73e8]"
                  />
                  <button
                    type="button"
                    onClick={handleApplyCustomUrl}
                    disabled={!customUrl.trim()}
                    className="px-4 py-2 bg-[#1a73e8] hover:bg-[#1557b0] disabled:opacity-50 text-white rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors shrink-0"
                  >
                    <Check className="w-4 h-4" />
                    <span>Apply URL</span>
                  </button>
                </div>

                {customUrl.trim() && (
                  <div className="mt-3 p-3 bg-white border border-[#e5e7eb] rounded-xl flex items-center gap-4">
                    <div className="w-20 h-20 bg-[#f8fafc] rounded-lg overflow-hidden shrink-0 border border-[#e5e7eb]">
                      <img
                        src={customUrl}
                        alt="URL Preview"
                        className="w-full h-full object-cover"
                        onError={() => setUrlPreviewValid(false)}
                        onLoad={() => setUrlPreviewValid(true)}
                      />
                    </div>
                    <div className="text-xs min-w-0">
                      <p className="font-semibold text-[#202124]">Live Image Check</p>
                      {urlPreviewValid === true && (
                        <p className="text-[#137333] flex items-center gap-1 font-medium mt-1">
                          <Check className="w-3.5 h-3.5" /> Image loaded successfully
                        </p>
                      )}
                      {urlPreviewValid === false && (
                        <p className="text-[#c5221f] font-medium mt-1">
                          Could not load this image URL. Check permissions or verify it points directly to an image.
                        </p>
                      )}
                      <p className="text-[11px] text-[#5f6368] mt-1 break-all line-clamp-2">{customUrl}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-[#e5e7eb] bg-[#f8fafc] flex items-center justify-between gap-3 text-xs shrink-0">
          <span className="text-[#5f6368]">
            Local uploads embed directly as Base64 inside exported HTML files.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-white border border-[#dadce0] hover:bg-[#f1f5f9] text-[#202124] font-medium rounded-lg transition-colors shrink-0"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
