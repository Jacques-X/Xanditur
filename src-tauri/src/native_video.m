#import <AppKit/AppKit.h>
#import <AVFoundation/AVFoundation.h>
#import <CoreVideo/CoreVideo.h>
#import <QuartzCore/QuartzCore.h>
#include <math.h>
#include <stdatomic.h>

typedef void (*VideoEvent)(const char *, const char *, double, double);

@interface VideoSurface : NSView
@property(nonatomic, readonly) AVSampleBufferDisplayLayer *displayLayer;
@end

@implementation VideoSurface
- (BOOL)wantsUpdateLayer { return YES; }
- (CALayer *)makeBackingLayer {
    AVSampleBufferDisplayLayer *layer = [AVSampleBufferDisplayLayer layer];
    layer.videoGravity = AVLayerVideoGravityResizeAspect;
    layer.backgroundColor = NSColor.blackColor.CGColor;
    return layer;
}
- (AVSampleBufferDisplayLayer *)displayLayer { return (AVSampleBufferDisplayLayer *)self.layer; }
- (NSView *)hitTest:(NSPoint)point { return nil; }
@end

@interface SharedVideo : NSObject {
    CVDisplayLinkRef displayLink;
    atomic_bool framePending;
    CMSampleBufferRef lastFrame;
    CMVideoFormatDescriptionRef format;
}
@property(nonatomic) AVPlayer *player;
@property(nonatomic) AVPlayerItemVideoOutput *frames;
@property(nonatomic) VideoSurface *audience;
@property(nonatomic) VideoSurface *outgoing;
@property(nonatomic) VideoSurface *preview;
@property(nonatomic, copy) NSString *previewKey;
@property(nonatomic, copy) NSString *key;
@property(nonatomic) id endObserver;
@property(nonatomic) VideoEvent event;
@property(nonatomic) BOOL looping;
@property(nonatomic) BOOL wantsPlay;
@property(nonatomic) BOOL prepared;
@property(nonatomic) BOOL ended;
@property(nonatomic) BOOL black;
@property(nonatomic) double fade;
@property(nonatomic) CFTimeInterval lastReport;
@property(nonatomic) CGDirectDisplayID displayId;
@property(nonatomic) uint32_t sequence;
- (void)drawAt:(CVTimeStamp)time;
- (BOOL)hasFrame;
@end

@implementation SharedVideo

static CVReturn displayFrame(CVDisplayLinkRef link, const CVTimeStamp *now,
                             const CVTimeStamp *outputTime, CVOptionFlags inFlags,
                             CVOptionFlags *outFlags, void *context) {
    (void)link; (void)now; (void)inFlags; (void)outFlags;
    SharedVideo *video = (__bridge SharedVideo *)context;
    if (!atomic_exchange(&video->framePending, true)) {
        CVTimeStamp time = *outputTime;
        dispatch_async(dispatch_get_main_queue(), ^{
            atomic_store(&video->framePending, false);
            [video drawAt:time];
        });
    }
    return kCVReturnSuccess;
}

- (instancetype)init {
    if ((self = [super init])) {
        atomic_init(&framePending, false);
        if (CVDisplayLinkCreateWithActiveCGDisplays(&displayLink) == kCVReturnSuccess) {
            CVDisplayLinkSetOutputCallback(displayLink, displayFrame, (__bridge void *)self);
        }
    }
    return self;
}

- (BOOL)hasFrame { return lastFrame != NULL; }

- (void)report:(NSString *)event {
    if (!self.key || !self.event) return;
    double t = CMTimeGetSeconds(self.player.currentTime);
    double d = CMTimeGetSeconds(self.player.currentItem.duration);
    self.event(self.key.UTF8String, event.UTF8String, isfinite(t) ? t : 0, isfinite(d) ? d : 0);
}

- (void)showAudience:(BOOL)show {
    CGFloat alpha = show ? 1 : 0;
    if (self.audience.alphaValue == alpha) return;
    [NSAnimationContext runAnimationGroup:^(NSAnimationContext *context) {
        context.duration = self.fade;
        self.audience.animator.alphaValue = alpha;
    }];
}

- (void)fadeOutgoing {
    VideoSurface *outgoing = self.outgoing;
    if (!outgoing) return;
    self.outgoing = nil;
    [NSAnimationContext runAnimationGroup:^(NSAnimationContext *context) {
        context.duration = self.fade;
        outgoing.animator.alphaValue = 0;
    } completionHandler:^{ [outgoing removeFromSuperview]; }];
}

- (void)clearFrames {
    if (lastFrame) { CFRelease(lastFrame); lastFrame = NULL; }
    if (format) { CFRelease(format); format = NULL; }
    [self.audience.displayLayer flushAndRemoveImage];
    [self.preview.displayLayer flushAndRemoveImage];
    self.preview.alphaValue = 0;
}

- (void)stop {
    if (displayLink && CVDisplayLinkIsRunning(displayLink)) CVDisplayLinkStop(displayLink);
    if (self.endObserver) {
        [NSNotificationCenter.defaultCenter removeObserver:self.endObserver];
        self.endObserver = nil;
    }
    [self.player pause];
    self.player = nil;
    self.frames = nil;
    self.key = nil;
    self.wantsPlay = NO;
    self.prepared = NO;
    self.ended = NO;
}

- (void)enqueue:(CMSampleBufferRef)sample on:(VideoSurface *)surface {
    if (!surface) return;
    AVSampleBufferDisplayLayer *layer = surface.displayLayer;
    if (layer.status == AVQueuedSampleBufferRenderingStatusFailed || layer.requiresFlushToResumeDecoding) [layer flush];
    if (layer.readyForMoreMediaData) [layer enqueueSampleBuffer:sample];
}

- (void)drawAt:(CVTimeStamp)time {
    AVPlayerItem *item = self.player.currentItem;
    if (!item) return;
    if (item.status == AVPlayerItemStatusFailed) {
        [self report:@"error"];
        [self stop];
        [self fadeOutgoing];
        [self showAudience:NO];
        [self clearFrames];
        return;
    }
    if (!self.prepared) return;
    CMTime wanted = [self.frames itemTimeForCVTimeStamp:time];
    if ([self.frames hasNewPixelBufferForItemTime:wanted]) {
        CMTime pts;
        CVPixelBufferRef pixels = [self.frames copyPixelBufferForItemTime:wanted itemTimeForDisplay:&pts];
        if (pixels) {
            if (format && !CMVideoFormatDescriptionMatchesImageBuffer(format, pixels)) {
                CFRelease(format);
                format = NULL;
            }
            if (!format) CMVideoFormatDescriptionCreateForImageBuffer(NULL, pixels, &format);
            CMSampleTimingInfo timing = {kCMTimeInvalid, pts, kCMTimeInvalid};
            CMSampleBufferRef sample = NULL;
            if (format && CMSampleBufferCreateReadyWithImageBuffer(NULL, pixels, format, &timing, &sample) == noErr) {
                CFArrayRef attachments = CMSampleBufferGetSampleAttachmentsArray(sample, true);
                CFMutableDictionaryRef info = (CFMutableDictionaryRef)CFArrayGetValueAtIndex(attachments, 0);
                CFDictionarySetValue(info, kCMSampleAttachmentKey_DisplayImmediately, kCFBooleanTrue);
                BOOL first = lastFrame == NULL;
                if (lastFrame) CFRelease(lastFrame);
                lastFrame = sample;
                [self enqueue:sample on:self.audience];
                if ([self.key isEqualToString:self.previewKey]) {
                    [self enqueue:sample on:self.preview];
                    self.preview.alphaValue = 1;
                }
                if (first) {
                    [self showAudience:!self.black];
                    [self fadeOutgoing];
                }
            }
            CFRelease(pixels);
        }
    }
    CFTimeInterval now = CACurrentMediaTime();
    if (now - self.lastReport >= 0.25 && item.status == AVPlayerItemStatusReadyToPlay) {
        self.lastReport = now;
        [self report:@"time"];
    }
}

- (void)restart {
    AVPlayer *player = self.player;
    [player seekToTime:kCMTimeZero toleranceBefore:kCMTimeZero toleranceAfter:kCMTimeZero
     completionHandler:^(BOOL finished) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (finished && self.player == player && self.wantsPlay) [player play];
        });
    }];
}

- (void)load:(NSString *)key path:(NSString *)path {
    [self stop];
    if (lastFrame && self.fade > 0 && !self.black && self.audience.alphaValue > 0) {
        [self.outgoing removeFromSuperview];
        self.outgoing = [[VideoSurface alloc] initWithFrame:self.audience.frame];
        self.outgoing.wantsLayer = YES;
        [self.audience.superview addSubview:self.outgoing positioned:NSWindowBelow relativeTo:self.audience];
        [self enqueue:lastFrame on:self.outgoing];
    }
    [self clearFrames];
    self.audience.alphaValue = 0;
    self.key = key;
    self.lastReport = 0;
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:path] options:nil];
    AVPlayerItem *item = [AVPlayerItem playerItemWithAsset:asset];
    // One pull output owns the decoded frames. Both layers receive the same image buffer.
    self.frames = [[AVPlayerItemVideoOutput alloc] initWithPixelBufferAttributes:nil];
    self.frames.suppressesPlayerRendering = YES;
    [item addOutput:self.frames];
    self.player = [AVPlayer playerWithPlayerItem:item];
    self.player.actionAtItemEnd = AVPlayerActionAtItemEndPause;
    __weak SharedVideo *weakSelf = self;
    self.endObserver = [NSNotificationCenter.defaultCenter
        addObserverForName:AVPlayerItemDidPlayToEndTimeNotification object:item
        queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *notification) {
            SharedVideo *video = weakSelf;
            if (video.player.currentItem != notification.object) return;
            if (video.looping && video.wantsPlay) [video restart];
            else {
                video.ended = YES;
                [video report:@"ended"];
            }
        }];
    if (!displayLink || CVDisplayLinkStart(displayLink) != kCVReturnSuccess) {
        [self report:@"error"];
        [self stop];
        [self fadeOutgoing];
        return;
    }
    [asset loadTracksWithMediaType:AVMediaTypeVideo completionHandler:^(NSArray<AVAssetTrack *> *tracks, NSError *error) {
        AVAssetTrack *track = tracks.firstObject;
        if (!track || error) {
            dispatch_async(dispatch_get_main_queue(), ^{
                SharedVideo *video = weakSelf;
                if (video.player.currentItem != item) return;
                [video report:@"error"];
                [video stop];
                [video fadeOutgoing];
            });
            return;
        }
        [track loadValuesAsynchronouslyForKeys:@[@"preferredTransform"] completionHandler:^{
            dispatch_async(dispatch_get_main_queue(), ^{
                SharedVideo *video = weakSelf;
                if (video.player.currentItem != item) return;
                // The raw output uses track coordinates. Bake rotation only when the file needs it.
                if (!CGAffineTransformIsIdentity(track.preferredTransform)) {
                    item.videoComposition = [AVMutableVideoComposition videoCompositionWithPropertiesOfAsset:asset];
                }
                video.prepared = YES;
                if (video.wantsPlay) [video.player play];
            });
        }];
    }];
}

- (void)layoutIn:(NSView *)host audience:(BOOL)audience key:(NSString *)key rect:(NSRect)rect {
    VideoSurface *surface = audience ? self.audience : self.preview;
    if (NSIsEmptyRect(rect)) {
        [surface removeFromSuperview];
        if (audience) self.audience = nil;
        else self.preview = nil;
        return;
    }
    if (!audience && ![self.previewKey isEqualToString:key]) {
        [surface.displayLayer flushAndRemoveImage];
        surface.alphaValue = 0;
        self.previewKey = key;
    }
    BOOL showingFrame = lastFrame && (audience || [self.key isEqualToString:key]);
    if (!host.isFlipped) rect.origin.y = NSHeight(host.bounds) - NSMaxY(rect);
    if (!surface || surface.superview != host) {
        [surface removeFromSuperview];
        surface = [[VideoSurface alloc] initWithFrame:rect];
        surface.wantsLayer = YES;
        surface.alphaValue = !showingFrame || (audience && self.black) ? 0 : 1;
        [host addSubview:surface positioned:NSWindowAbove relativeTo:nil];
        if (audience) self.audience = surface;
        else self.preview = surface;
    }
    if (!audience) surface.alphaValue = showingFrame ? 1 : 0;
    surface.frame = rect;
    if (showingFrame) [self enqueue:lastFrame on:surface];
    if (audience) {
        self.outgoing.frame = rect;
        CGDirectDisplayID screen = [host.window.screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue];
        if (displayLink && screen && screen != self.displayId &&
            CVDisplayLinkSetCurrentCGDisplay(displayLink, screen) == kCVReturnSuccess) {
            self.displayId = screen;
        }
    }
}
@end

static SharedVideo *sharedVideo(void) {
    static SharedVideo *video;
    if (!video) video = [SharedVideo new];
    return video;
}

void xanditur_video_surface(void *view, bool audience, const char *key,
                            double x, double y, double w, double h) {
    NSString *slide = key ? [NSString stringWithUTF8String:key] : nil;
    [sharedVideo() layoutIn:(__bridge NSView *)view audience:audience key:slide rect:NSMakeRect(x, y, w, h)];
}

void xanditur_video_update(uint32_t sequence, const char *key, const char *path, bool play,
                           bool loop, bool black, double fade, VideoEvent callback) {
    SharedVideo *video = sharedVideo();
    if (sequence < video.sequence) return;
    video.sequence = sequence;
    video.event = callback;
    video.fade = fade;
    video.black = black;
    if (!path) {
        [video stop];
        [video fadeOutgoing];
        [video showAudience:NO];
        NSTimeInterval duration = video.fade;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(duration * NSEC_PER_SEC)),
                       dispatch_get_main_queue(), ^{
            if (!video.player) [video clearFrames];
        });
        return;
    }
    NSString *clip = [NSString stringWithUTF8String:key];
    if (![clip isEqualToString:video.key]) [video load:clip path:[NSString stringWithUTF8String:path]];
    [video showAudience:video.hasFrame && !black];
    if (black) [video fadeOutgoing];
    video.looping = loop;
    if (video.wantsPlay != play) {
        video.wantsPlay = play;
        if (!play) [video.player pause];
        else if (video.ended) {
            video.ended = NO;
            [video restart];
        } else if (video.prepared) [video.player play];
    }
}

void xanditur_video_close(void) {
    SharedVideo *video = sharedVideo();
    [video stop];
    [video clearFrames];
    [video.audience removeFromSuperview];
    [video.preview removeFromSuperview];
    [video.outgoing removeFromSuperview];
    video.outgoing = nil;
    video.audience = nil;
    video.preview = nil;
    video.previewKey = nil;
    video.sequence = 0;
}
