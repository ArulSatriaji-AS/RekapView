'use client';

import {
  VideoItem,
  VideoStatus,
  calculateSelectionSummary,
  formatViews,
  isSafeHttpUrl,
} from '@/lib/rekap-utils';

interface VideoResultsTableProps {
  videos: VideoItem[];
  selectedIds: Set<string>;
  searching: boolean;
  exportingType: 'xlsx' | 'pdf' | null;
  markingReported?: boolean;
  unlockingVideoId?: string | null;
  resetting?: boolean;
  statusMessage: { type: 'info' | 'error' | 'success'; text: string } | null;
  fallbackAllVideos?: VideoItem[];
  onShowAllFallbackVideos?: () => void;
  onToggleSelect: (videoId: string) => void;
  onToggleSelectAll: () => void;
  onUpdateVideoField: (
    videoId: string,
    field: 'talent' | 'status',
    value: string
  ) => void;
  onExportExcel: () => void;
  onExportPdf: () => void;
  onMarkReported: () => void;
  onUnlockVideo: (videoId: string) => void;
  onRequestReset: () => void;
}

export function VideoResultsTable({
  videos,
  selectedIds,
  searching,
  exportingType,
  markingReported = false,
  unlockingVideoId = null,
  resetting = false,
  statusMessage,
  fallbackAllVideos = [],
  onShowAllFallbackVideos,
  onToggleSelect,
  onToggleSelectAll,
  onUpdateVideoField,
  onExportExcel,
  onExportPdf,
  onMarkReported,
  onUnlockVideo,
  onRequestReset,
}: VideoResultsTableProps) {
  const { selectedCount, totalViews } = calculateSelectionSummary(videos, selectedIds);
  const unlockedVideos = videos.filter((v) => !v.isLocked);
  const allUnlockedSelected =
    unlockedVideos.length > 0 &&
    unlockedVideos.every((v) => selectedIds.has(v.video_id));

  return (
    <section id="rekap" className="scroll-mt-24 space-y-6">
      {statusMessage && (
        <div
          role="status"
          className={`neu-extruded-sm rounded-2xl px-5 py-3.5 text-sm font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            statusMessage.type === 'error'
              ? 'text-[#B91C1C]'
              : statusMessage.type === 'success'
              ? 'text-[#1F54DE]'
              : 'text-[#0B162C]'
          }`}
        >
          <span>{statusMessage.text}</span>
          {fallbackAllVideos.length > 0 && onShowAllFallbackVideos && (
            <button
              type="button"
              onClick={onShowAllFallbackVideos}
              className="neu-btn-primary px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tampilkan Semua ({fallbackAllVideos.length} Video)
            </button>
          )}
        </div>
      )}

      {/* Urutan 2 (Tengah): Kartu Daftar Video Ditemukan */}
      <div className="neu-extruded rounded-2xl p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-bold text-[#0B162C]">
              Daftar Video Ditemukan
            </h2>
            <span className="text-xs font-semibold tabular-nums text-[#0B162C]/65">
              {videos.length} video
            </span>
          </div>

          <button
            type="button"
            disabled={resetting}
            onClick={onRequestReset}
            className="neu-btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold text-[#0B162C] hover:text-[#1F54DE] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {resetting ? 'Mereset...' : 'Reset Data Testing'}
          </button>
        </div>

        <div className="neu-inset rounded-2xl p-2 sm:p-3 w-full overflow-x-auto">
          {searching ? (
            <div className="p-4 space-y-3">
              <div className="h-11 rounded-xl bg-[#E4E9F2] animate-pulse" />
              <div className="h-11 rounded-xl bg-[#E4E9F2] animate-pulse" />
              <div className="h-11 rounded-xl bg-[#E4E9F2] animate-pulse" />
            </div>
          ) : videos.length === 0 ? (
            <div className="py-14 px-4 text-center">
              <p className="text-base font-semibold text-[#0B162C]">
                Belum ada video ditampilkan
              </p>
              <p className="mt-1.5 text-sm text-[#0B162C]/65 max-w-md mx-auto">
                Pilih akun terhubung lalu klik Cari Video, atau tempelkan link video langsung untuk mulai merekap views.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[960px] text-left border-collapse">
              <thead>
                <tr className="bg-[#0B162C] text-white text-xs font-semibold">
                  <th className="py-3.5 px-3 rounded-l-xl text-center w-24">
                    <div className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua video tersedia"
                        checked={allUnlockedSelected}
                        disabled={unlockedVideos.length === 0}
                        onChange={onToggleSelectAll}
                        className="h-4 w-4 accent-[#1F54DE] cursor-pointer disabled:cursor-not-allowed"
                      />
                      <span>Pilih</span>
                    </div>
                  </th>
                  <th className="py-3.5 px-3 whitespace-nowrap">Tanggal</th>
                  <th className="py-3.5 px-3 whitespace-nowrap">Platform</th>
                  <th className="py-3.5 px-3 whitespace-nowrap">Link Video</th>
                  <th className="py-3.5 px-3">Topik/Caption</th>
                  <th className="py-3.5 px-3 text-right whitespace-nowrap">Views</th>
                  <th className="py-3.5 px-3 whitespace-nowrap w-40">Talent</th>
                  <th className="py-3.5 px-3 rounded-r-xl whitespace-nowrap w-32">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D1D9E6]/70 text-sm">
                {videos.map((video) => {
                  const isChecked = !video.isLocked && selectedIds.has(video.video_id);
                  const safeUrl = isSafeHttpUrl(video.url) ? video.url : '#';

                  return (
                    <tr
                      key={video.video_id}
                      data-locked={video.isLocked ? 'true' : 'false'}
                      className={`transition-colors ${
                        video.isLocked
                          ? 'bg-[#EAEFF7]/60 text-[#0B162C]/55'
                          : 'hover:bg-white/45 text-[#0B162C]'
                      }`}
                    >
                      <td className="py-3.5 px-3 text-center">
                        {video.isLocked ? (
                          <div className="flex flex-col items-center gap-1">
                            <input
                              type="checkbox"
                              checked={false}
                              disabled
                              aria-label={`Video ${video.video_id} sudah diinput`}
                              className="h-4 w-4 accent-[#1F54DE] cursor-not-allowed opacity-40"
                            />
                            <span className="text-[11px] font-semibold text-[#0B162C]/65 whitespace-nowrap">
                              Sudah Diinput
                            </span>
                          </div>
                        ) : (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => onToggleSelect(video.video_id)}
                            aria-label={`Pilih video ${video.caption}`}
                            className="h-4 w-4 accent-[#1F54DE] cursor-pointer"
                          />
                        )}
                      </td>

                      <td className="py-3.5 px-3 font-mono text-xs tabular-nums whitespace-nowrap">
                        {video.date}
                      </td>

                      <td className="py-3.5 px-3 font-semibold whitespace-nowrap">
                        {video.platform}
                      </td>

                      <td className="py-3.5 px-3 max-w-[180px]">
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-[#1F54DE] hover:underline block truncate"
                          title={video.url}
                        >
                          {video.url}
                        </a>
                      </td>

                      <td className="py-3.5 px-3 max-w-[260px]">
                        <p className="line-clamp-2 text-xs leading-relaxed">
                          {video.caption}
                        </p>
                      </td>

                      <td className="py-3.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                        {formatViews(video.views)}
                      </td>

                      <td className="py-3.5 px-3">
                        <input
                          type="text"
                          value={video.talent}
                          disabled={video.isLocked}
                          onChange={(e) =>
                            onUpdateVideoField(video.video_id, 'talent', e.target.value)
                          }
                          placeholder="Nama talent"
                          aria-label={`Talent untuk ${video.caption}`}
                          className="neu-inset w-full h-9 px-3 rounded-lg text-xs text-[#0B162C] placeholder:text-[#0B162C]/35 disabled:opacity-60 focus:outline-2 focus:outline-[#1F54DE]"
                        />
                      </td>

                      <td className="py-3.5 px-3">
                        {video.isLocked ? (
                          <div className="flex flex-col items-start gap-1">
                            <span className="text-xs font-semibold text-[#0B162C]/70 whitespace-nowrap">
                              Sudah Diinput
                            </span>
                            <button
                              type="button"
                              disabled={unlockingVideoId === video.video_id || resetting}
                              onClick={() => onUnlockVideo(video.video_id)}
                              className="text-[11px] font-semibold text-[#1F54DE] hover:underline disabled:opacity-50 cursor-pointer whitespace-nowrap"
                            >
                              {unlockingVideoId === video.video_id
                                ? 'Membuka...'
                                : 'Buka Kunci'}
                            </button>
                          </div>
                        ) : (
                          <select
                            value={video.status}
                            onChange={(e) =>
                              onUpdateVideoField(
                                video.video_id,
                                'status',
                                e.target.value as VideoStatus
                              )
                            }
                            aria-label={`Status untuk ${video.caption}`}
                            className="neu-inset w-full h-9 px-2.5 rounded-lg text-xs font-semibold text-[#0B162C] focus:outline-2 focus:outline-[#1F54DE]"
                          >
                            <option value="Tayang">Tayang</option>
                            <option value="Selesai">Selesai</option>
                          </select>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Urutan 3 (Bawah Tabel): Kartu Ringkasan Total Video Dipilih, Total Views & Export */}
      <div
        data-testid="summary-export-card"
        className="neu-extruded rounded-2xl p-6 md:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
      >
        <div className="flex flex-wrap items-center gap-8 sm:gap-12">
          <div>
            <p className="text-xs font-semibold text-[#0B162C]/70">
              Total Video Dipilih
            </p>
            <p
              data-testid="selected-count"
              className="mt-1 text-3xl font-bold text-[#0B162C] tabular-nums"
            >
              {selectedCount}
            </p>
          </div>

          <div className="h-10 w-px bg-[#D1D9E6] hidden sm:block" aria-hidden="true" />

          <div>
            <p className="text-xs font-semibold text-[#0B162C]/70">
              Total Views
            </p>
            <p
              data-testid="total-views"
              className="mt-1 text-3xl font-bold text-[#1F54DE] tabular-nums"
            >
              {formatViews(totalViews)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={selectedCount === 0 || exportingType !== null || markingReported}
            onClick={onExportExcel}
            className="neu-btn-primary px-5 py-3 rounded-xl text-sm font-semibold whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            {exportingType === 'xlsx' ? 'Mengekspor Excel...' : 'Export Excel'}
          </button>

          <button
            type="button"
            disabled={selectedCount === 0 || exportingType !== null || markingReported}
            onClick={onExportPdf}
            className="neu-btn-primary px-5 py-3 rounded-xl text-sm font-semibold whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            {exportingType === 'pdf' ? 'Mengekspor PDF...' : 'Export PDF'}
          </button>

          <button
            type="button"
            disabled={selectedCount === 0 || exportingType !== null || markingReported}
            onClick={onMarkReported}
            className="neu-btn-navy px-5 py-3 rounded-xl text-sm font-semibold whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            {markingReported ? 'Menandai...' : 'Tandai Sudah Diinput'}
          </button>
        </div>
      </div>
    </section>
  );
}
