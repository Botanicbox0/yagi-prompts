/**
 * Bilingual dictionary for Campaign Ops v2:
 * Krea-style Action Home, Integrated Meeting Scheduler, Intake v2 (Locked Format / Freestyle / Contest /
 * Open UGC Cap / Pre-publish Review / Hybrid Bonus), Consumer Link Submission & D+7~14 Measurement,
 * Template-Only Private Pass & In-Platform Contracts, and Admin Consoles.
 *
 * Kept separate from `messages/campaign-ops.ts` so `tests/brands/campaign-ops-copy-and-css.test.ts`
 * retains its strict digit/price invariants on legacy C1 keys while customer UI strings stay natural
 * and free of internal tools or jargon.
 */

export const campaignOpsV2En = {
  home: {
    eyebrow: 'With YAGI Team',
    workspaceTitle: '{name} · Operations',
    activeSubtitle: '{projects} active · {waiting} waiting · {views} views',
    freshLead: 'Pick the workflow that matches the output you need to send a brief right away.',
    primaryCta: 'Start a project brief',
    meetingCta: 'Book a meeting',
    templatesCta: 'Creator templates',
    playPreview: 'Play preview',
    pausePreview: 'Pause preview',
    waitingTitle: 'Waiting for review',
    waitingReviewCta: 'Review now',
    waitingOpenCta: 'Open',
    projectsTitle: 'Active projects',
    openRoomCta: 'Open room',
    viewAllProjects: 'All projects',
    campaignPostsStat: '{posts} posts · {views} views',
    campaignNoPostsYet: 'Awaiting posts',
    stageProgressAria: 'Step {step} of 4 · {label}',
    revisionTag: 'Revision',
    kpi: {
      pendingLabel: 'Needs review',
      pendingZeroHint: 'All caught up',
      pendingCountHint: 'Reviews, shortlist & replies',
      activeLabel: 'Active operations',
      campaignsAndPostsHint: '{posts} creator posts live',
      viewsLabel: 'Total views',
      reactionsLabel: 'Reactions (likes + comments)',
    },
    actionQueue: {
      title: 'Ready for your decision',
      countBadge: '{count} pending',
      roomReviewBadge: 'Room review',
      storyboardReviewBadge: 'Storyboard review',
      contentReviewBadge: 'Draft approval',
      shortlistBadge: 'Creator shortlist',
      unreadBadge: 'New messages',
      meetingBadge: 'Upcoming meeting',
      contentReviewLine: '{count} creator cuts waiting for approval',
      shortlistLine: '{count} matched creators ready to pick',
      unreadLine: '{count} unread studio replies',
      meetingLine: 'Scheduled for {when} · {format}',
      contentReviewCta: 'Approve cuts',
      shortlistCta: 'Pick creators',
      unreadCta: 'Reply in room',
      allClearTitle: 'Nothing waiting on your side',
      allClearBody: 'New drafts, shortlist picks, and live post metrics appear here as each milestone opens.',
    },
    badges: {
      requested: 'Brief received',
      active: 'In progress',
      shortlist: 'Shortlist',
      storyboard: 'Storyboard',
      draft: 'Draft review',
      revision: 'In revision',
      live: 'Live',
      done: 'Completed',
    },
    linearStages: {
      requested: 'Brief received',
      storyboard: 'Storyboard',
      draft: 'Draft',
      done: 'Completed',
    },
    projectCard: {
      tracks: {
        creator_campaign: 'Creator Campaign',
        studio_film: 'Single Film',
        template_build: 'Exclusive Template',
        other: 'Production',
      },
      budgetLabel: 'Budget',
      deadlineLabel: 'Deadline',
      postsMetricLabel: 'Posts',
      viewsMetricLabel: 'Views',
      pendingMetricLabel: 'To review',
      noScheduleLabel: 'Timeline open',
      shortlistAction: 'Pick candidates ({count})',
      reviewAction: 'Review cuts ({count})',
      campaignBriefCta: 'Campaign workspace',
    },
    doors: {
      sectionTitle: 'Start something new',
      prepareLabel: 'You provide',
      receiveLabel: 'You get',
      campaigns: {
        title: 'Creator Campaign',
        prepare: 'Product & brief',
        receive: 'Published creator short-form videos and per-post view metrics',
        spectrumLeft: 'Full format',
        spectrumCenter: 'How much your brand locks in',
        spectrumRight: 'Outcome only',
        subModes: {
          locked_format: {
            title: 'Locked format rollout',
            desc: 'Participants recreate your locked format using their own face.',
          },
          freestyle: {
            title: 'Freestyle creative',
            desc: 'Creators handle planning and shooting within your guidelines.',
          },
          contest: {
            title: 'Creative contest',
            desc: 'Open submissions where your brand picks the winning cuts.',
          },
        },
        viewAll: 'View campaigns & performance',
      },
      production: {
        title: 'Single Film Production',
        prepare: 'Product & references',
        receive: 'One finished brand film after upfront storyboard sign-off',
        cta: 'Request film production',
        viewAll: 'Production workflow',
      },
      template: {
        title: 'Brand-Exclusive Template',
        prepare: 'Brand format concept',
        receive: 'Private invite link and in-platform contract tracking',
        pricingNote: 'Separate build fee · $30 per generated creator',
        cta: 'Commission a template',
        viewAll: 'Manage template passes',
      },
    },
    meetingsPanel: {
      title: 'Meetings',
      bookNew: 'Book a meeting',
      empty: 'No meetings booked yet. Book a session if you want to align on scope or budget together.',
      manageLink: 'Manage schedule',
      openMeet: 'Join video call',
    },
    performanceWall: {
      title: 'Content performance',
      postsMetric: 'Published posts',
      viewsMetric: 'Total views',
      engagementMetric: 'Reactions (likes + comments)',
      measuredBasis: 'Across {count} measured posts',
      viewsLabel: 'Views',
      likesCommentsLabel: 'Likes · Comments',
      unmeasuredLabel: 'Pending',
      lastMeasured: 'Last checked {date}',
      openPost: 'Source',
      viewsShort: '{views} views',
      reactionsShort: '{count} reactions',
      viewAllPerformance: 'View all performance',
      emptyBody: 'Creators’ published reels and daily performance tracking appear here once live.',
      showcaseTitle: 'Sample formats ready to launch',
      sampleLabel: 'Sample',
      useFormat: 'Request this format',
      showcaseNames: {
        wearable_look: 'Runway locked format',
        editorial_blue: 'Editorial freestyle',
        rain_editorial: 'Mood film contest',
      },
    },
    resetOnboarding: {
      heroAriaLabel: 'Brand campaign launch builder and viral format showcase',
      eyebrow: 'BRAND CAMPAIGN STUDIO',
      title: 'Viral AI campaigns\nfrom one format',
      subtitle: 'Pick a verified viral format or bring your own template—then run creator seeding across Instagram Reels and TikTok.',
      moatSection: {
        eyebrow: 'Format expansion',
        title: 'One original format, replicated across multiple creator faces',
        subtitle:
          'Lock your brand message, product cues, and pacing into one master format—then scale consistently across diverse creator feeds.',
        masterBadge: 'Master format',
        expansionArrowLabel: '1 → N faces',
        variantsHeading: 'Same format · 4 distinct creators',
        selfieBadge: 'Source',
        resultBadge: 'Creator output',
        compareNote:
          'The scene, message, and beat stay consistent while each creator appears with natural facial fidelity.',
        statsPill: '9 flagship films · 2M+ views · 300+ organic cutdowns',
        useFormatCta: 'Launch campaign with this format',
        shortNames: {
          someones_x: "Someone's X",
          interview_90s: '90s Street Interview',
          sakuranbo: 'Sakuranbo Challenge',
        },
        examples: {
          someones_x: {
            tag: 'Interactive viral format',
            title: "Someone's X · Interactive Reality",
            summary: 'One dramatic set and beat adapts cleanly to different creators with natural emotion.',
          },
          interview_90s: {
            tag: 'Retro street frame',
            title: '90s Street Interview',
            summary: 'Keep your brand styling and camera framing fixed while swapping creators per reel.',
          },
          sakuranbo: {
            tag: 'Choreography loop',
            title: 'Sakuranbo Beat Challenge',
            summary: 'Repeat beat-locked choreography and character staging seamlessly across creator faces.',
          },
          wearable_look: {
            tag: 'Runway lookbook',
            title: 'Couture garment rollout',
            summary: 'Preserves seasonal silhouettes across matched fashion creators in 9:16.',
          },
        },
      },
      walkthroughSection: {
        eyebrow: 'Operating flow',
        title: 'Five steps from brief to live report',
        subtitle: 'Everything happens inside your workspace: brief alignment, template setup, creator approval, dual-channel rollout, and metrics.',
        steps: [
          {
            badge: '01 · Brief',
            title: 'Lock campaign goal & target scale',
            desc: 'Share your launch timing, reel count, and budget band via quick presets or one prompt.',
            highlightLabel: 'Typical intake',
            highlightValue: 'Goal · Volume · Budget band',
          },
          {
            badge: '02 · Format',
            title: 'TWINGS format or brand-built template',
            desc: 'Start with a verified viral format or import a template your brand team created in Studio.',
            highlightLabel: 'Template options',
            highlightValue: 'Recommended format / Brand template',
          },
          {
            badge: '03 · Selection',
            title: 'Brand picks or studio-managed casting',
            desc: 'Approve every applicant shortlist yourself or delegate full creator casting to the TWINGS team.',
            highlightLabel: 'Approval control',
            highlightValue: 'Brand approval / Managed selection',
          },
          {
            badge: '04 · Channels',
            title: 'Roll out across Instagram Reels & TikTok',
            desc: 'Creators publish reviewed 9:16 reels to their Instagram Reels and TikTok feeds on schedule.',
            highlightLabel: 'Supported feeds',
            highlightValue: 'Instagram Reels · TikTok',
          },
          {
            badge: '05 · Report',
            title: 'Track views and request secondary rights',
            desc: 'Inspect post-by-post performance and clear secondary ad usage inside your campaign room.',
            highlightLabel: 'Measured loop',
            highlightValue: 'Post metrics · Secondary usage',
          },
        ],
      },
    },
    activeCockpit: {
      walkthroughToggleLabel: 'How it works',
      walkthroughHideLabel: 'Hide guide',
      launchNewCta: 'Start new campaign',
      emptyWallHint: 'Creator reels and post metrics appear here once published.',
      modalTitle: 'Start a new campaign',
      modalSubtitle: 'Configure format route, Instagram/TikTok channels, volume, and approval mode.',
      closeModalLabel: 'Close',
      stageLabels: {
        briefing: 'Brief',
        format: 'Format',
        casting: 'Casting',
        production: 'Reels Live',
        complete: 'Reported',
      },
    },
  },
  intake: {
    campaignModesTitle: 'Campaign structure',
    campaignModesHint: 'Pick how participants produce content for this campaign.',
    campaignModes: {
      locked_format: {
        title: 'Locked format',
        desc: 'Participants generate using your locked brand video format.',
      },
      freestyle: {
        title: 'Freestyle',
        desc: 'Lock required mentions and guidelines; creators craft original variations.',
      },
      contest: {
        title: 'Contest',
        desc: 'Invite broad entries and award top-ranked submissions.',
      },
    },
    selectionModes: {
      brand_picks: {
        title: 'Brand selects',
        desc: 'Review applicants and approve participants yourself.',
      },
      studio_picks: {
        title: 'YAGI team casting',
        desc: 'We shortlist and cast matching creators for your brief.',
      },
      open_ugc: {
        title: 'Open UGC (cap enforced)',
        desc: 'Anyone within the participant cap can join immediately with one-click slot reservation.',
      },
    },
    participantCapLabel: 'Open UGC participant cap',
    participantCapHint: 'Set the maximum number of participants so rewards stay within budget (1–5,000).',
    payoutModelTitle: 'Reward & settlement structure',
    payoutModels: {
      flat: {
        title: 'Fixed fee per creator',
        desc: 'Pay a guaranteed amount per verified social upload.',
      },
      hybrid: {
        title: 'Base fee + View bonus',
        desc: 'Guaranteed base reward plus automatic performance bonus calculated from D+7~14 views.',
      },
      per_view: {
        title: 'View-based performance',
        desc: 'Reward proportional to verified view count up to the per-creator cap.',
      },
    },
    baseFeeLabel: 'Target base fee (KRW, optional)',
    viewBonusCapLabel: 'Max bonus cap per person (KRW, optional)',
    settlementWindowLabel: 'Metrics confirmation window (after post date)',
    settlementWindowOption: 'D+{days} days',
    reviewTimingLabel: 'Approval timing',
    reviewTimings: {
      post_publish: {
        title: 'Post-publish link verification',
        desc: 'Creators upload directly and submit their post link for verification.',
      },
      pre_publish: {
        title: 'Pre-publish draft approval',
        desc: 'Creators submit an unlisted draft first and publish only after approval.',
      },
    },
    freestyleGuidelinesLabel: 'Required guidelines & elements (one per line)',
    freestyleGuidelinesPlaceholder: 'Show product texture within first 3 seconds\nInclude brand hashtag and #ad disclosure',
    budgetHintLabel: 'Rough target budget (KRW or note)',
    budgetHintPlaceholder: 'e.g. 5,000,000 KRW total including creator fees',
    templateBuildNoticeTitle: 'Template-Only Build Pricing & Rules',
    templateBuildNoticeBody:
      'Template creation is quoted separately. Every creator using your invite link signs in to TWINGS personally, signs an in-platform contract, and triggers a $30 per-creator usage fee.',
    templateSeatEstimateLabel: 'Expected creator count',
    templateContractScopeLabel: 'Requested usage & secondary rights scope',
    templateContractScopePlaceholder: 'e.g. 6-month organic + paid social ads rights across Korea',
    meetingStepTitle: 'Book a kickoff meeting (optional)',
    meetingStepBody: 'Reserve a meeting right now so we can lock scope, budget, and creator rewards together.',
    meetingToggleLabel: 'Schedule a meeting along with this brief',
  },
  meetings: {
    pageTitle: 'Meetings & Schedule',
    pageSubtitle:
      'Finalize campaign scope, budget, and creator rewards with the YAGI team. In-person sessions are available in Seoul; all other regions connect online.',
    regionLabel: 'Your location',
    regions: {
      seoul: 'Seoul',
      outside_seoul: 'Outside Seoul (Korea)',
      overseas: 'Overseas',
    },
    formatLabel: 'Meeting format',
    formats: {
      in_person: 'In-person (Seoul Studio)',
      online: 'Online video call',
    },
    onlineEnforcedNotice: 'Non-Seoul and overseas locations automatically use online video meetings.',
    studioAddressLabel: 'Seoul Studio: Gangnam-gu, Seoul (exact address sent upon confirmation)',
    dateLabel: 'Select date (KST)',
    slotLabel: 'Available 30-min slots (KST)',
    noSlots: 'No open slots left on this date. Please pick another day.',
    loadingSlots: 'Loading available times…',
    contactNameLabel: 'Contact name',
    contactEmailLabel: 'Email for invite link',
    contactPhoneLabel: 'Phone (optional)',
    topicLabel: 'Agenda notes (optional)',
    topicPlaceholder: 'e.g. Q1 launch seeding format and reward structure',
    budgetHintLabel: 'Target budget range (optional)',
    submitCta: 'Confirm meeting booking',
    submitting: 'Booking…',
    bookSuccess: 'Your meeting request has been booked.',
    slotTakenError: 'That slot was just reserved. Please pick another available time.',
    genericError: 'Something went wrong while updating your booking. Please try again.',
    datePastError: 'Choose today or a future date.',
    listTitle: 'Scheduled meetings',
    listEmpty: 'No meetings booked yet.',
    cancelCta: 'Cancel meeting',
    cancelConfirmCta: 'Confirm cancel',
    cancelKeepCta: 'Keep',
    joinOnlineCta: 'Join online meeting',
    statuses: {
      requested: 'Requested',
      confirmed: 'Confirmed',
      rescheduled: 'Rescheduled',
      cancelled: 'Cancelled',
      completed: 'Completed',
    },
  },
  templates: {
    brandPageTitle: 'Template Passes & In-Platform Contracts',
    brandPageSubtitle:
      'Share your private invite link with influencers. Creators sign in to TWINGS, sign the digital contract inside the platform, and generate under your per-seat plan ($30/person).',
    emptyTitle: 'No active template passes yet',
    emptyBody: 'Commission a Template-Only Build project and the YAGI team will issue your private invite link and digital contract here.',
    commissionCta: 'Commission a template build',
    inviteLinkLabel: 'Creator invite URL',
    copyLink: 'Copy invite link',
    copied: 'Copied',
    seatsUsed: '{used} / {max} seats used',
    seatsProgressAria: 'Seat usage: {used} of {max} seats',
    perSeatFee: '${usd} per creator ({krw} KRW eq.)',
    buildFeeLabel: 'Build fee',
    signedContractsTitle: 'Signed creator contracts ({count})',
    signedContractsEmpty: 'No creator has signed this contract yet.',
    signerCol: 'Creator',
    handleCol: 'Social handle',
    signedAtCol: 'Signed on',
    versionCol: 'Contract version',
    usageCol: 'Generation fee',
    awaitingGeneration: 'Signed · awaiting generation',
    billingStatuses: {
      recorded: 'Pending billing',
      invoiced: 'Invoiced',
      settled: 'Settled',
      waived: 'Included',
    },
    statuses: {
      draft: 'Draft',
      active: 'Active',
      paused: 'Paused',
      closed: 'Closed',
    },
    consumer: {
      eyebrow: 'Brand Template Pass',
      signInTitle: 'Sign in with TWINGS to continue',
      signInBody:
        'This brand template requires a personal TWINGS account for identity verification and in-platform contract signing before generating your video.',
      signInCta: 'Sign in / Create TWINGS account',
      seatsFullTitle: 'All seats for this template pass are filled',
      seatsFullBody: 'Please contact the brand organizer to request additional seats.',
      unavailableTitle: 'This template pass is currently closed or expired',
      contractTitle: 'In-Platform Creator Contract',
      contractVersion: 'Version {version}',
      usageScope: 'Usage scope',
      signerNameLabel: 'Full legal or stage name',
      snsHandleLabel: 'Primary social handle (e.g. @creator)',
      portraitConsentLabel: 'I agree to use only my own verified portrait photo and follow the contract terms above.',
      signAndContinueCta: 'Sign contract & continue to studio',
      signing: 'Signing contract…',
      receiptBadge: 'In-platform contract signed',
      receiptMeta: 'Signed as {name} on {date}',
      launchGeneratorCta: 'Verify portrait & generate video',
      perSeatNote: 'Your generation seat is covered by the commissioning brand.',
    },
  },
  consumer: {
    modeLabels: {
      locked_format: 'Locked Format',
      freestyle: 'Freestyle',
      contest: 'Contest',
    },
    openUgcBadge: 'Instant Join UGC · {remaining} / {cap} spots left',
    openUgcFullBadge: 'UGC Cap Reached ({cap} / {cap})',
    instantSelectedNotice: 'Spot reserved immediately. Upload your video and register your social post link.',
    draftRequiredTitle: 'Pre-publish Draft Approval Required',
    draftRequiredBody: 'Submit an unlisted draft or preview link first. Once approved, upload to social media and register your public post link.',
    draftApprovedBadge: 'Draft approved — ready to publish on SNS',
    draftWaitingBadge: 'Draft submitted — waiting for approval',
    draftUrlLabel: 'Draft video link (unlisted / preview URL)',
    draftSubmitCta: 'Submit draft for approval',
    draftResubmitCta: 'Update draft link',
    disclosureCheckbox: 'I included required hashtags/mentions and clear sponsorship disclosure (#ad / #광고).',
    linkGuideTitle: 'Register Your Social Post Link',
    linkGuideBody: 'Once uploaded to Instagram, TikTok, or YouTube, paste your public post URL below. TWINGS automatically tracks performance for {days} days.',
    measurementTitle: 'Official Studio Performance Tracking (D+{days})',
    measurementTimeline: [
      'Post link registered',
      'YAGI team measuring views (D+{days})',
      'Reward settled',
    ],
    latestMetricsLabel: 'Views {views} · Likes {likes} · Comments {comments}',
    estimatedBonusLabel: 'Estimated reward so far: {amount}',
    settlementDateLabel: 'Settlement confirmation date: {date}',
    noSelfReportNeeded: 'You do not need to enter view counts manually. TWINGS measures verified metrics from your registered link.',
    signedTemplatesTitle: 'My Brand Template Contracts',
    signedTemplatesEmpty: 'No private brand template contracts signed yet.',
  },
  admin: {
    meetingsNav: 'Brand Meetings',
    templatesNav: 'Template Passes',
    meetingsTitle: 'Brand Meeting Scheduler Board',
    availabilityTitle: 'Weekly Consultation Availability (KST)',
    calendarConfigured: 'Google Calendar connected',
    calendarFallback: 'Internal slot schedule mode (set GOOGLE_CALENDAR_* for live sync)',
    confirmMeetingCta: 'Confirm booking',
    completeMeetingCta: 'Mark completed',
    cancelMeetingCta: 'Cancel booking',
    meetUrlPlaceholder: 'https://meet.google.com/...',
    crawlPanelTitle: 'Official Post Metrics Batch Recorder (Metrics Snapshot)',
    crawlPanelHint: 'Paste lines as: postUrl, views, likes, comments, shares, saves (comma or tab separated). Automatically updates brand dashboard & hybrid bonuses within caps.',
    crawlSingleCta: 'Record snapshot',
    crawlBatchCta: 'Apply batch snapshots',
    lockSettlementCta: 'Lock D+7~14 settlement',
    approveDraftCta: 'Approve pre-publish draft',
    templatePassTitle: 'Brand Template-Only Passes',
    createPassCta: 'Issue template pass',
  },
  ops: {
    viewCard: 'Cards',
    viewTable: 'Table',
    searchPlaceholder: 'Search campaigns, briefs, or formats…',
    productionSearchPlaceholder: 'Search production projects or briefs…',
    modeCol: 'Format',
    stageCol: 'Stage',
    metricsCol: 'Live output',
    updatedCol: 'Updated',
    openAction: 'Open',
    postsCount: '{count} posts',
    viewsCount: '{views} views',
    noPostsYet: 'Awaiting posts',
    explainers: {
      campaignsTitle: 'Three execution structures',
      campaignsSubtitle: 'Choose how strictly your visual format is locked versus creator direction.',
      modes: {
        locked_format: {
          badge: '1 → N Lock',
          title: 'Locked format rollout',
          desc: 'One verified master beat multiplies cleanly into creator cuts.',
          ratioLabel: '9:16 Master Lock',
          metricTag: 'Frame sync',
        },
        freestyle: {
          badge: 'Adaptive Frame',
          title: 'Freestyle creative',
          desc: 'Mandatory product cues locked, framing adapts across 9:16, 4:5, and 16:9.',
          ratioLabel: 'Multi-ratio guide',
          metricTag: 'Creator voice',
        },
        contest: {
          badge: 'Ranking Funnel',
          title: 'Creative contest',
          desc: 'Open creator entries filter down to your top-performing brand winners.',
          ratioLabel: 'Entries → Winners',
          metricTag: 'Performance pick',
        },
      },
      productionTitle: 'Single-film production flow',
      productionSubtitle: 'Aligned frame-by-frame in the room from first brief through final master.',
      productionSteps: {
        brief: 'Brief lock',
        storyboard: 'Storyboard sign-off',
        draft: 'Cut review',
        master: 'Master delivery',
      },
    },
  },
} as const;

export type CampaignOpsV2Copy = {
  home: {
    eyebrow: string;
    workspaceTitle: string;
    activeSubtitle: string;
    freshLead: string;
    primaryCta: string;
    meetingCta: string;
    templatesCta: string;
    playPreview: string;
    pausePreview: string;
    waitingTitle: string;
    waitingReviewCta: string;
    waitingOpenCta: string;
    projectsTitle: string;
    openRoomCta: string;
    viewAllProjects: string;
    campaignPostsStat: string;
    campaignNoPostsYet: string;
    stageProgressAria: string;
    revisionTag: string;
    kpi: {
      pendingLabel: string;
      pendingZeroHint: string;
      pendingCountHint: string;
      activeLabel: string;
      campaignsAndPostsHint: string;
      viewsLabel: string;
      reactionsLabel: string;
    };
    actionQueue: {
      title: string;
      countBadge: string;
      roomReviewBadge: string;
      storyboardReviewBadge: string;
      contentReviewBadge: string;
      shortlistBadge: string;
      unreadBadge: string;
      meetingBadge: string;
      contentReviewLine: string;
      shortlistLine: string;
      unreadLine: string;
      meetingLine: string;
      contentReviewCta: string;
      shortlistCta: string;
      unreadCta: string;
      allClearTitle: string;
      allClearBody: string;
    };
    badges: Record<'requested' | 'active' | 'shortlist' | 'storyboard' | 'draft' | 'revision' | 'live' | 'done', string>;
    linearStages: Record<'requested' | 'storyboard' | 'draft' | 'done', string>;
    projectCard: {
      tracks: Record<'creator_campaign' | 'studio_film' | 'template_build' | 'other', string>;
      budgetLabel: string;
      deadlineLabel: string;
      postsMetricLabel: string;
      viewsMetricLabel: string;
      pendingMetricLabel: string;
      noScheduleLabel: string;
      shortlistAction: string;
      reviewAction: string;
      campaignBriefCta: string;
    };
    doors: {
      sectionTitle: string;
      prepareLabel: string;
      receiveLabel: string;
      campaigns: {
        title: string;
        prepare: string;
        receive: string;
        spectrumLeft: string;
        spectrumCenter: string;
        spectrumRight: string;
        subModes: Record<'locked_format' | 'freestyle' | 'contest', { title: string; desc: string }>;
        viewAll: string;
      };
      production: {
        title: string;
        prepare: string;
        receive: string;
        cta: string;
        viewAll: string;
      };
      template: {
        title: string;
        prepare: string;
        receive: string;
        pricingNote: string;
        cta: string;
        viewAll: string;
      };
    };
    meetingsPanel: {
      title: string;
      bookNew: string;
      empty: string;
      manageLink: string;
      openMeet: string;
    };
    performanceWall: {
      title: string;
      postsMetric: string;
      viewsMetric: string;
      engagementMetric: string;
      measuredBasis: string;
      viewsLabel: string;
      likesCommentsLabel: string;
      unmeasuredLabel: string;
      lastMeasured: string;
      openPost: string;
      viewsShort: string;
      reactionsShort: string;
      viewAllPerformance: string;
      emptyBody: string;
      showcaseTitle: string;
      sampleLabel: string;
      useFormat: string;
      showcaseNames: Record<'wearable_look' | 'editorial_blue' | 'rain_editorial', string>;
    };
    resetOnboarding: {
      heroAriaLabel: string;
      eyebrow: string;
      title: string;
      subtitle: string;
      moatSection: {
        eyebrow: string;
        title: string;
        subtitle: string;
        masterBadge: string;
        expansionArrowLabel: string;
        variantsHeading: string;
        selfieBadge: string;
        resultBadge: string;
        compareNote: string;
        statsPill: string;
        useFormatCta: string;
        shortNames: Record<'someones_x' | 'interview_90s' | 'sakuranbo', string>;
        examples: Record<'someones_x' | 'interview_90s' | 'sakuranbo' | 'wearable_look', {
          tag: string;
          title: string;
          summary: string;
        }>;
      };
      walkthroughSection: {
        eyebrow: string;
        title: string;
        subtitle: string;
        steps: readonly {
          badge: string;
          title: string;
          desc: string;
          highlightLabel: string;
          highlightValue: string;
        }[];
      };
    };
    activeCockpit: {
      walkthroughToggleLabel: string;
      walkthroughHideLabel: string;
      launchNewCta: string;
      emptyWallHint: string;
      modalTitle: string;
      modalSubtitle: string;
      closeModalLabel: 'Close' | string;
      stageLabels: {
        briefing: string;
        format: string;
        casting: string;
        production: string;
        complete: string;
      };
    };
  };
  intake: {
    campaignModesTitle: string;
    campaignModesHint: string;
    campaignModes: Record<'locked_format' | 'freestyle' | 'contest', { title: string; desc: string }>;
    selectionModes: Record<'brand_picks' | 'studio_picks' | 'open_ugc', { title: string; desc: string }>;
    participantCapLabel: string;
    participantCapHint: string;
    payoutModelTitle: string;
    payoutModels: Record<'flat' | 'hybrid' | 'per_view', { title: string; desc: string }>;
    baseFeeLabel: string;
    viewBonusCapLabel: string;
    settlementWindowLabel: string;
    settlementWindowOption: string;
    reviewTimingLabel: string;
    reviewTimings: Record<'post_publish' | 'pre_publish', { title: string; desc: string }>;
    freestyleGuidelinesLabel: string;
    freestyleGuidelinesPlaceholder: string;
    budgetHintLabel: string;
    budgetHintPlaceholder: string;
    templateBuildNoticeTitle: string;
    templateBuildNoticeBody: string;
    templateSeatEstimateLabel: string;
    templateContractScopeLabel: string;
    templateContractScopePlaceholder: string;
    meetingStepTitle: string;
    meetingStepBody: string;
    meetingToggleLabel: string;
  };
  meetings: {
    pageTitle: string;
    pageSubtitle: string;
    regionLabel: string;
    regions: Record<'seoul' | 'outside_seoul' | 'overseas', string>;
    formatLabel: string;
    formats: Record<'in_person' | 'online', string>;
    onlineEnforcedNotice: string;
    studioAddressLabel: string;
    dateLabel: string;
    slotLabel: string;
    noSlots: string;
    loadingSlots: string;
    contactNameLabel: string;
    contactEmailLabel: string;
    contactPhoneLabel: string;
    topicLabel: string;
    topicPlaceholder: string;
    budgetHintLabel: string;
    submitCta: string;
    submitting: string;
    bookSuccess: string;
    slotTakenError: string;
    genericError: string;
    datePastError: string;
    listTitle: string;
    listEmpty: string;
    cancelCta: string;
    cancelConfirmCta: string;
    cancelKeepCta: string;
    joinOnlineCta: string;
    statuses: Record<'requested' | 'confirmed' | 'rescheduled' | 'cancelled' | 'completed', string>;
  };
  templates: {
    brandPageTitle: string;
    brandPageSubtitle: string;
    emptyTitle: string;
    emptyBody: string;
    commissionCta: string;
    inviteLinkLabel: string;
    copyLink: string;
    copied: string;
    seatsUsed: string;
    seatsProgressAria: string;
    perSeatFee: string;
    buildFeeLabel: string;
    signedContractsTitle: string;
    signedContractsEmpty: string;
    signerCol: string;
    handleCol: string;
    signedAtCol: string;
    versionCol: string;
    usageCol: string;
    awaitingGeneration: string;
    billingStatuses: Record<'recorded' | 'invoiced' | 'settled' | 'waived', string>;
    statuses: Record<'draft' | 'active' | 'paused' | 'closed', string>;
    consumer: {
      eyebrow: string;
      signInTitle: string;
      signInBody: string;
      signInCta: string;
      seatsFullTitle: string;
      seatsFullBody: string;
      unavailableTitle: string;
      contractTitle: string;
      contractVersion: string;
      usageScope: string;
      signerNameLabel: string;
      snsHandleLabel: string;
      portraitConsentLabel: string;
      signAndContinueCta: string;
      signing: string;
      receiptBadge: string;
      receiptMeta: string;
      launchGeneratorCta: string;
      perSeatNote: string;
    };
  };
  consumer: {
    modeLabels: Record<'locked_format' | 'freestyle' | 'contest', string>;
    openUgcBadge: string;
    openUgcFullBadge: string;
    instantSelectedNotice: string;
    draftRequiredTitle: string;
    draftRequiredBody: string;
    draftApprovedBadge: string;
    draftWaitingBadge: string;
    draftUrlLabel: string;
    draftSubmitCta: string;
    draftResubmitCta: string;
    disclosureCheckbox: string;
    linkGuideTitle: string;
    linkGuideBody: string;
    measurementTitle: string;
    measurementTimeline: readonly string[];
    latestMetricsLabel: string;
    estimatedBonusLabel: string;
    settlementDateLabel: string;
    noSelfReportNeeded: string;
    signedTemplatesTitle: string;
    signedTemplatesEmpty: string;
  };
  admin: {
    meetingsNav: string;
    templatesNav: string;
    meetingsTitle: string;
    availabilityTitle: string;
    calendarConfigured: string;
    calendarFallback: string;
    confirmMeetingCta: string;
    completeMeetingCta: string;
    cancelMeetingCta: string;
    meetUrlPlaceholder: string;
    crawlPanelTitle: string;
    crawlPanelHint: string;
    crawlSingleCta: string;
    crawlBatchCta: string;
    lockSettlementCta: string;
    approveDraftCta: string;
    templatePassTitle: string;
    createPassCta: string;
  };
  ops: {
    viewCard: string;
    viewTable: string;
    searchPlaceholder: string;
    productionSearchPlaceholder: string;
    modeCol: string;
    stageCol: string;
    metricsCol: string;
    updatedCol: string;
    openAction: string;
    postsCount: string;
    viewsCount: string;
    noPostsYet: string;
    explainers: {
      campaignsTitle: string;
      campaignsSubtitle: string;
      modes: Record<'locked_format' | 'freestyle' | 'contest', {
        badge: string;
        title: string;
        desc: string;
        ratioLabel: string;
        metricTag: string;
      }>;
      productionTitle: string;
      productionSubtitle: string;
      productionSteps: {
        brief: string;
        storyboard: string;
        draft: string;
        master: string;
      };
    };
  };
};

export const campaignOpsV2Ko: CampaignOpsV2Copy = {
  home: {
    eyebrow: 'TWINGS 팀과 협업',
    workspaceTitle: '{name} · 캠페인 운영',
    activeSubtitle: '진행 {projects}건 · 확인 대기 {waiting}건 · 누적 조회 {views}',
    freshLead: '원하는 결과물에 맞는 방식을 고르면 바로 의뢰할 수 있어요.',
    primaryCta: '새 프로젝트 의뢰',
    meetingCta: '미팅 예약',
    templatesCta: '크리에이터 템플릿',
    playPreview: '미리보기 재생',
    pausePreview: '미리보기 일시정지',
    waitingTitle: '지금 확인할 것',
    waitingReviewCta: '확인하기',
    waitingOpenCta: '열기',
    projectsTitle: '진행 중인 프로젝트',
    openRoomCta: '룸 열기',
    viewAllProjects: '모든 프로젝트',
    campaignPostsStat: '게시 {posts} · 조회 {views}',
    campaignNoPostsYet: '게시 대기',
    stageProgressAria: '4단계 중 {step}단계 · {label}',
    revisionTag: '수정',
    kpi: {
      pendingLabel: '처리 대기 작업',
      pendingZeroHint: '모두 확인 완료',
      pendingCountHint: '검수·선정·메시지 포함',
      activeLabel: '진행 프로젝트',
      campaignsAndPostsHint: '총 {posts}편 게시 완료',
      viewsLabel: '누적 조회수',
      reactionsLabel: '반응 (좋아요+댓글)',
    },
    actionQueue: {
      title: '지금 결정할 작업',
      countBadge: '{count}건 대기',
      roomReviewBadge: '룸 시안 검수',
      storyboardReviewBadge: '스토리보드 검수',
      contentReviewBadge: '시안 승인 필요',
      shortlistBadge: '크리에이터 후보 선정',
      unreadBadge: '새 메시지',
      meetingBadge: '예정 미팅',
      contentReviewLine: '크리에이터 시안 {count}편이 승인 대기 중입니다',
      shortlistLine: '선별 추천된 크리에이터 {count}명 중 참여자를 골라주세요',
      unreadLine: '읽지 않은 스튜디오 메시지 {count}건',
      meetingLine: '{when} · {format} 진행',
      contentReviewCta: '시안 확인',
      shortlistCta: '후보 선정',
      unreadCta: '룸에서 확인',
      allClearTitle: '지금 바로 처리할 대기가 없어요',
      allClearBody: '새 시안, 크리에이터 후보, 게시 성과가 열리면 이곳에 바로 모입니다.',
    },
    badges: {
      requested: '의뢰 접수',
      active: '진행 중',
      shortlist: '후보 선정',
      storyboard: '스토리보드',
      draft: '시안 확인',
      revision: '수정 중',
      live: '게시 중',
      done: '완료',
    },
    linearStages: {
      requested: '접수',
      storyboard: '스토리보드',
      draft: '시안',
      done: '완료',
    },
    projectCard: {
      tracks: {
        creator_campaign: '크리에이터 캠페인',
        studio_film: '영상 단건 제작',
        template_build: '전용 템플릿',
        other: '제작 프로젝트',
      },
      budgetLabel: '예산',
      deadlineLabel: '마감',
      postsMetricLabel: '게시',
      viewsMetricLabel: '조회수',
      pendingMetricLabel: '확인 필요',
      noScheduleLabel: '일정 조율 중',
      shortlistAction: '후보 선정 ({count})',
      reviewAction: '시안 확인 ({count})',
      campaignBriefCta: '캠페인 상세',
    },
    doors: {
      sectionTitle: '새로 시작하기',
      prepareLabel: '준비할 것',
      receiveLabel: '받는 것',
      campaigns: {
        title: '크리에이터 캠페인',
        prepare: '제품, 가이드',
        receive: '크리에이터가 올린 숏폼과 게시물별 조회수',
        spectrumLeft: '포맷 전부',
        spectrumCenter: '브랜드가 정하는 범위',
        spectrumRight: '결과만',
        subModes: {
          locked_format: {
            title: '고정 포맷 확산',
            desc: '정한 포맷을 참여자가 본인 얼굴로 다시 만들어요.',
          },
          freestyle: {
            title: '자유 제작',
            desc: '가이드만 지키면 기획과 촬영은 참여자가 해요.',
          },
          contest: {
            title: '공모전',
            desc: '응모작 중에서 브랜드가 수상작을 골라요.',
          },
        },
        viewAll: '캠페인·성과 보기',
      },
      production: {
        title: '영상 단건 제작',
        prepare: '제품, 레퍼런스',
        receive: '스토리보드 합의 후 완성 영상 1편',
        cta: '단건 제작 의뢰',
        viewAll: '제작 과정',
      },
      template: {
        title: '인플루언서 전용 템플릿',
        prepare: '브랜드 포맷 기획',
        receive: '전용 초대 링크와 계약 관리',
        pricingNote: '구축비 별도 · 참여자 생성당 42,000원 ($30)',
        cta: '전용 템플릿 의뢰',
        viewAll: '패스·계약 관리',
      },
    },
    meetingsPanel: {
      title: '미팅',
      bookNew: '미팅 예약',
      empty: '예약된 미팅이 없어요. 범위나 예산을 같이 정하려면 미팅을 잡아 주세요.',
      manageLink: '일정 관리',
      openMeet: '화상 회의 입장',
    },
    performanceWall: {
      title: '콘텐츠 성과',
      postsMetric: '등록 게시물',
      viewsMetric: '누적 조회수',
      engagementMetric: '반응 (좋아요+댓글)',
      measuredBasis: '{count}개 게시물 기준',
      viewsLabel: '조회',
      likesCommentsLabel: '좋아요 · 댓글',
      unmeasuredLabel: '집계 전',
      lastMeasured: '최근 확인 {date}',
      openPost: '원본',
      viewsShort: '조회 {views}',
      reactionsShort: '반응 {count}',
      viewAllPerformance: '전체 성과 보기',
      emptyBody: '크리에이터가 게시한 릴스와 조회수·반응 추이가 집계를 시작하면 이곳에 카드로 보입니다.',
      showcaseTitle: '바로 시작할 수 있는 예시 포맷',
      sampleLabel: '예시',
      useFormat: '이 포맷으로 의뢰',
      showcaseNames: {
        wearable_look: '런웨이 고정 포맷',
        editorial_blue: '에디토리얼 자유 제작',
        rain_editorial: '무드 필름 공모전',
      },
    },
    resetOnboarding: {
      heroAriaLabel: '브랜드 캠페인 의뢰 빌더와 바이럴 포맷 쇼케이스',
      eyebrow: '브랜드 캠페인 스튜디오',
      title: '셀카 한 장으로 넓히는\n바이럴 AI 캠페인',
      subtitle: '브랜드 무드에 맞는 포맷을 고르거나 직접 만든 템플릿을 연결해 인스타그램 릴스와 틱톡으로 확장하세요.',
      moatSection: {
        eyebrow: '실제 확장 구조',
        title: '원본 포맷 하나로, 다양한 인물까지 일관된 확장',
        subtitle:
          '브랜드 메시지와 연출을 원본 포맷 1편에 녹여두면, 여러 명의 얼굴을 넣어도 동일한 톤과 퀄리티로 확산할 수 있어요.',
        masterBadge: '원본 포맷',
        expansionArrowLabel: '1 → N 확장',
        variantsHeading: '같은 포맷 · 서로 다른 4명의 생성 예시',
        selfieBadge: '원본',
        resultBadge: '생성 결과',
        compareNote: '배경·무드·메시지는 그대로 유지되고 각 크리에이터의 이목구비와 표정만 자연스럽게 반영돼요.',
        statsPill: '영상 9편 · 200만 뷰+ · 파생 오가닉 콘텐츠 300건+',
        useFormatCta: '이 포맷으로 캠페인 열기',
        shortNames: {
          someones_x: '누군가의 X',
          interview_90s: '90년대 거리 인터뷰',
          sakuranbo: '사쿠란보 비트 챌린지',
        },
        examples: {
          someones_x: {
            tag: '댓글 확산형 포맷',
            title: '누군가의 X 바이럴 포맷',
            summary: '한 가지 몰입형 세트와 연출 톤 위에 서로 다른 인물을 자연스럽게 대입해 확산해요.',
          },
          interview_90s: {
            tag: '레트로 거리 인터뷰',
            title: '90년대 거리 인터뷰',
            summary: '브랜드 착장과 레트로 카메라 워킹은 고정하고 참여 크리에이터의 얼굴만 바꿔가며 제작해요.',
          },
          sakuranbo: {
            tag: '비트 리듬 챌린지',
            title: '사쿠란보 비트 챌린지',
            summary: '음악 박자에 맞춘 안무·무대 구도를 유지한 채 여러 크리에이터 피드로 확장해요.',
          },
          wearable_look: {
            tag: '패션·뷰티 룩북',
            title: '하이패션 런웨이 룩북',
            summary: '의상 실루엣과 피부 톤을 유지한 채 여러 크리에이터 피드로 확장해요.',
          },
        },
      },
      walkthroughSection: {
        eyebrow: '캠페인 운영 흐름',
        title: '브리프부터 성과 리포트까지 5단계',
        subtitle: '목적과 규모만 남겨주시면 포맷 준비, 크리에이터 모집·승인, 인스타그램 릴스·틱톡 게시와 수치 집계까지 한 흐름으로 진행돼요.',
        steps: [
          {
            badge: '01 · 브리프',
            title: '목적·수량·예산 범위 설정',
            desc: '목적에 맞는 예시를 선택하거나 원하는 조건을 한 문장으로 적어 바로 구성을 맞춰요.',
            highlightLabel: '입력 항목',
            highlightValue: '목적 · 콘텐츠 수량 · 예산 범위',
          },
          {
            badge: '02 · 포맷',
            title: '맞춤 포맷 또는 브랜드 직접 제작 템플릿',
            desc: 'TWINGS가 제안하는 바이럴 포맷을 쓰거나, 브랜드가 직접 제작한 템플릿으로 시작해요.',
            highlightLabel: '템플릿 선택',
            highlightValue: '추천 맞춤 포맷 / 직접 제작 템플릿',
          },
          {
            badge: '03 · 모집·승인',
            title: '직접 선별 또는 TWINGS 팀 일임',
            desc: '모집된 인원을 브랜드가 직접 검토·승인하거나 조건에 맞춰 일임 승인으로 출발할 수 있어요.',
            highlightLabel: '승인 방식',
            highlightValue: '브랜드 직접 승인 / TWINGS 팀 일임',
          },
          {
            badge: '04 · 확산 채널',
            title: '인스타그램 릴스·틱톡 동시 게시',
            desc: '사전 검수를 마친 9:16 숏폼 영상이 참여 크리에이터의 인스타그램 릴스와 틱톡에 올라가요.',
            highlightLabel: '지원 채널',
            highlightValue: '인스타그램 릴스 · 틱톡',
          },
          {
            badge: '05 · 성과·활용',
            title: '게시물 조회수 집계와 2차 활용',
            desc: '참여자별 조회수와 반응을 한 화면에서 보고, 성과가 좋은 영상은 광고용 2차 활용으로 이어가요.',
            highlightLabel: '리포트',
            highlightValue: '실시간 조회수 · 2차 활용 승인',
          },
        ],
      },
    },
    activeCockpit: {
      walkthroughToggleLabel: '진행 방식 보기',
      walkthroughHideLabel: '안내 닫기',
      launchNewCta: '새 캠페인 시작',
      emptyWallHint: '크리에이터가 영상을 게시하면 이곳에서 조회수와 함께 바로 볼 수 있어요.',
      modalTitle: '새 캠페인 시작',
      modalSubtitle: '목적, 템플릿 방식, 인스타그램 릴스·틱톡, 승인 방식을 한 번에 설정해 의뢰하세요.',
      closeModalLabel: '닫기',
      stageLabels: {
        briefing: '접수',
        format: '포맷',
        casting: '모집',
        production: '제작·게시',
        complete: '완료',
      },
    },
  },
  intake: {
    campaignModesTitle: '캠페인 운영 방식',
    campaignModesHint: '참여 크리에이터가 어떤 자유도로 영상을 만들지 선택하세요.',
    campaignModes: {
      locked_format: {
        title: '고정 포맷 확산',
        desc: '동일한 포맷·구도 안에 각 참여자 얼굴과 연출만 자연스럽게 입혀 확산합니다.',
      },
      freestyle: {
        title: '자유 제작',
        desc: '주제와 필수 포함 요소만 지정하고 크리에이터가 자유롭게 컷을 구성합니다.',
      },
      contest: {
        title: '공모전',
        desc: '공개 응모를 받아 브랜드와 야기 팀이 우수작 및 순위를 선정합니다.',
      },
    },
    selectionModes: {
      brand_picks: {
        title: '브랜드 직접 선별',
        desc: '지원자 프로필과 SNS를 보고 브랜드가 직접 참여자를 확정합니다.',
      },
      studio_picks: {
        title: '야기 팀 맞춤 섭외',
        desc: '조건에 맞는 크리에이터를 야기 팀이 선별해 제안합니다.',
      },
      open_ugc: {
        title: '무선별 전체 보상 (UGC · 상한 제한)',
        desc: '설정한 참여 상한 인원까지 선착순 즉시 참여하고 링크 인증 후 보상을 받습니다.',
      },
    },
    participantCapLabel: 'UGC 최대 참여 상한 인원',
    participantCapHint: '예산 초과를 막기 위해 참여 가능한 최대 인원 수를 반드시 지정해 주세요 (1~5,000명).',
    payoutModelTitle: '보상 지급 및 성과 정산 구조',
    payoutModels: {
      flat: {
        title: '고정 단가 지급',
        desc: '게시 링크 확인 후 1인당 약속된 금액을 지급합니다.',
      },
      hybrid: {
        title: '기본금 + 조회수 추가 보상',
        desc: '기본금에 더해 게시 후 7~14일 조회수 성과에 따른 추가 보상을 상한 내에서 자동 산정합니다.',
      },
      per_view: {
        title: '조회수 성과 비례형',
        desc: '게시 후 측정된 조회수에 비례해 인당 상한선까지 보상을 지급합니다.',
      },
    },
    baseFeeLabel: '1인 기본금 구상안 (원, 선택)',
    viewBonusCapLabel: '1인 최대 성과 상한 (원, 선택)',
    settlementWindowLabel: '게시 후 성과 확정 기간',
    settlementWindowOption: '게시 후 {days}일',
    reviewTimingLabel: '영상 검수 시점',
    reviewTimings: {
      post_publish: {
        title: '게시 후 링크 검수',
        desc: '참여자가 업로드한 SNS 게시물 링크를 등록하면 가이드라인 준수를 확인합니다.',
      },
      pre_publish: {
        title: '게시 전 사전 검수',
        desc: '비공개·초안 링크로 먼저 승인받은 뒤 SNS에 공개 게시합니다.',
      },
    },
    freestyleGuidelinesLabel: '필수 포함 요소 · 가이드라인 (한 줄에 하나씩)',
    freestyleGuidelinesPlaceholder: '첫 3초 내 제품 질감 클로즈업 포함\n필수 해시태그 및 #광고 표기 준수',
    budgetHintLabel: '간단한 구상 예산 (예: 총 500만 원 내외)',
    budgetHintPlaceholder: '예: 크리에이터 보상 포함 총 500만 원 / 30명 규모',
    templateBuildNoticeTitle: '인플루언서 템플릿 단독 제작 비용 안내',
    templateBuildNoticeBody:
      '템플릿 구축 비용은 별도 견적으로 책정되며, 브랜드가 직접 섭외한 인원은 개인 TWINGS 가입 및 플랫폼 내 계약 동의 후 생성 1인당 42,000원 ($30)의 수수료가 부과됩니다.',
    templateSeatEstimateLabel: '예상 생성 인원 수',
    templateContractScopeLabel: '계약에 담을 활용 범위 · 기간',
    templateContractScopePlaceholder: '예: 게시일로부터 6개월간 브랜드 공식 SNS 및 퍼포먼스 광고 2차 활용',
    meetingStepTitle: '범위·예산 확정을 위한 미팅 예약 (선택)',
    meetingStepBody: '의뢰서를 보내면서 바로 30분 킥오프 미팅 시간을 잡아 두시면 미팅 후 바로 견적서와 세팅을 진행합니다.',
    meetingToggleLabel: '의뢰 제출과 함께 미팅 일정도 바로 예약하기',
  },
  meetings: {
    pageTitle: '미팅 일정 및 예약',
    pageSubtitle:
      '미팅에서 캠페인 범위, 예산, 보상 구조를 확정하고 바로 전용 포맷과 견적서를 받아보세요. 서울은 대면/비대면을 고를 수 있고, 서울 외 지역 및 해외는 비대면 화상 미팅으로 진행됩니다.',
    regionLabel: '미팅 지역 선택',
    regions: {
      seoul: '서울',
      outside_seoul: '서울 외 지역 (국내)',
      overseas: '해외',
    },
    formatLabel: '진행 방식',
    formats: {
      in_person: '대면 미팅 (서울 스튜디오)',
      online: '비대면 화상 미팅',
    },
    onlineEnforcedNotice: '서울 외 지역 및 해외는 비대면 화상 미팅만 선택할 수 있습니다.',
    studioAddressLabel: '서울 스튜디오 대면 미팅 (예약 확정 시 상세 위치 안내)',
    dateLabel: '날짜 선택 (한국 시간 KST)',
    slotLabel: '예약 가능한 시간 (30분 단위)',
    noSlots: '선택한 날짜에는 예약 가능한 시간이 남아 있지 않습니다. 다른 날짜를 선택해 주세요.',
    loadingSlots: '예약 가능한 시간을 불러오는 중…',
    contactNameLabel: '담당자 성함',
    contactEmailLabel: '초대장을 받을 이메일',
    contactPhoneLabel: '연락처 (선택)',
    topicLabel: '사전 전달 안건 (선택)',
    topicPlaceholder: '예: 신제품 런칭 30명 고정 포맷 + 조회수 보너스 구조 상담',
    budgetHintLabel: '구상 중인 예산 메모 (선택)',
    submitCta: '미팅 일정 예약 확정',
    submitting: '예약 처리 중…',
    bookSuccess: '미팅 예약이 접수되었습니다. 확정 및 참여 안내가 곧 전달됩니다.',
    slotTakenError: '방금 다른 예약이 먼저 확정되었습니다. 다른 시간대를 선택해 주세요.',
    genericError: '예약 처리 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.',
    datePastError: '오늘 이후의 날짜를 선택해 주세요.',
    listTitle: '우리 브랜드 미팅 내역',
    listEmpty: '아직 예약된 미팅이 없습니다.',
    cancelCta: '예약 취소',
    cancelConfirmCta: '취소 확정',
    cancelKeepCta: '유지',
    joinOnlineCta: '화상 미팅 링크 열기',
    statuses: {
      requested: '예약 요청됨',
      confirmed: '확정됨',
      rescheduled: '일정 변경됨',
      cancelled: '취소됨',
      completed: '미팅 완료',
    },
  },
  templates: {
    brandPageTitle: '브랜드 전용 템플릿 패스 · 계약 관리',
    brandPageSubtitle:
      '인플루언서에게 전용 초대 링크를 공유하세요. 참여자는 개인 TWINGS 가입 후 플랫폼 안에서 계약을 체결하고 영상을 생성(1인당 42,000원 ($30))합니다.',
    emptyTitle: '발급된 전용 템플릿 패스가 아직 없습니다',
    emptyBody: '인플루언서 템플릿 단독 제작을 의뢰하시면 전용 링크와 플랫폼 내 디지털 계약서가 여기에 표시됩니다.',
    commissionCta: '템플릿 단독 제작 의뢰하기',
    inviteLinkLabel: '참여자용 전용 초대 링크',
    copyLink: '초대 링크 복사',
    copied: '복사됨',
    seatsUsed: '{used} / {max}명 생성 사용',
    seatsProgressAria: '생성 한도 {max}명 중 {used}명 사용됨',
    perSeatFee: '1인 생성당 {krw}원 (${usd})',
    buildFeeLabel: '템플릿 제작비',
    signedContractsTitle: '체결된 계약 ({count}건)',
    signedContractsEmpty: '아직 이 템플릿 계약에 서명한 참여자가 없습니다.',
    signerCol: '참여자',
    handleCol: 'SNS 계정',
    signedAtCol: '서명 일시',
    versionCol: '계약 버전',
    usageCol: '정산 상태',
    awaitingGeneration: '서명 완료 · 생성 대기',
    billingStatuses: {
      recorded: '정산 예정',
      invoiced: '청구 완료',
      settled: '정산 완료',
      waived: '패스 포함',
    },
    statuses: {
      draft: '준비 중',
      active: '사용 가능',
      paused: '일시 중지',
      closed: '종료됨',
    },
    consumer: {
      eyebrow: '브랜드 전용 템플릿 초대',
      signInTitle: 'TWINGS 개인 계정 가입 · 로그인 후 이용할 수 있습니다',
      signInBody:
        '본인 얼굴 인증과 초상권 보호, 그리고 브랜드와의 디지털 계약 체결을 위해 개인 TWINGS 계정으로 로그인해 주세요.',
      signInCta: 'TWINGS 로그인 / 무료 가입하기',
      seatsFullTitle: '배정된 참여 인원 한도가 모두 찼습니다',
      seatsFullBody: '초대한 브랜드 담당자에게 생성 한도 추가를 요청해 주세요.',
      unavailableTitle: '현재 비활성화되었거나 기간이 만료된 템플릿 초대 링크입니다',
      contractTitle: '플랫폼 내 크리에이터 디지털 계약서',
      contractVersion: '계약 버전 {version}',
      usageScope: '활용 범위 안내',
      signerNameLabel: '계약 서명자 실명 (또는 활동명)',
      snsHandleLabel: '주요 활동 SNS 핸들 (예: @username)',
      portraitConsentLabel: '본인 얼굴 사진만 사용하며, 위 브랜드 계약 조건 및 TWINGS 초상권 정책에 동의합니다.',
      signAndContinueCta: '계약 서명하고 스튜디오로 이동',
      signing: '계약 체결 중…',
      receiptBadge: '플랫폼 내 계약 체결 완료',
      receiptMeta: '{name}님 · 서명일 {date}',
      launchGeneratorCta: '본인 얼굴 인증하고 영상 생성하기',
      perSeatNote: '해당 템플릿 생성 비용은 의뢰 브랜드가 부담합니다.',
    },
  },
  consumer: {
    modeLabels: {
      locked_format: '고정 포맷',
      freestyle: '자유 제작 (Freestyle)',
      contest: '공모전',
    },
    openUgcBadge: '무선별 즉시 참여 · 남은 자리 {remaining} / {cap}명',
    openUgcFullBadge: '선착순 마감 ({cap} / {cap}명)',
    instantSelectedNotice: '참여 자리가 즉시 확보되었습니다. 영상을 제작해 업로드한 뒤 아래에 SNS 게시 링크를 등록해 주세요.',
    draftRequiredTitle: '업로드 전 사전 시안 검수 캠페인',
    draftRequiredBody: 'SNS에 공개 올리기 전, 먼저 비공개/초안 링크를 등록해 승인을 받아야 게시 링크를 제출할 수 있습니다.',
    draftApprovedBadge: '시안 승인 완료 — 이제 SNS에 업로드하고 링크를 등록하세요',
    draftWaitingBadge: '시안 검수 중 — 승인 알림 후 게시해 주세요',
    draftUrlLabel: '사전 검수용 영상 초안 링크',
    draftSubmitCta: '초안 링크 제출하기',
    draftResubmitCta: '초안 링크 수정하기',
    disclosureCheckbox: '필수 해시태그·계정 태그 및 광고 표기(#광고 등)를 모두 포함했습니다.',
    linkGuideTitle: 'SNS 업로드 링크 등록',
    linkGuideBody: '인스타그램 릴스·틱톡·유튜브 쇼츠에 영상을 올린 뒤 게시물 링크를 등록하세요. 이후 게시일 기준 {days}일 동안 야기 팀이 조회수와 반응을 자동 확인합니다.',
    measurementTitle: '야기 팀 성과 측정 현황 (게시 후 {days}일 정산)',
    measurementTimeline: [
      '게시 링크 등록',
      '조회수 측정 중 ({days}일)',
      '보상 정산 확정',
    ],
    latestMetricsLabel: '조회수 {views} · 좋아요 {likes} · 댓글 {comments}',
    estimatedBonusLabel: '현재 기준 예상 지급액: {amount}',
    settlementDateLabel: '성과 확정 예정일: {date}',
    noSelfReportNeeded: '참여자가 직접 조회수를 캡처해 입력할 필요 없이 등록된 링크를 통해 야기 팀이 수치를 확인합니다.',
    signedTemplatesTitle: '내가 서명한 브랜드 전용 템플릿 계약',
    signedTemplatesEmpty: '서명한 전용 템플릿 계약이 아직 없습니다.',
  },
  admin: {
    meetingsNav: '브랜드 미팅 보드',
    templatesNav: '전용 템플릿 패스',
    meetingsTitle: '브랜드 미팅 예약 현황 관리',
    availabilityTitle: '주간 미팅 가능 시간대 설정 (KST)',
    calendarConfigured: 'Google Calendar 연동 활성됨',
    calendarFallback: '내부 슬롯 예약 모드 (GOOGLE_CALENDAR_* 설정 시 자동 캘린더 동기화)',
    confirmMeetingCta: '예약 확정',
    completeMeetingCta: '완료 처리',
    cancelMeetingCta: '예약 취소',
    meetUrlPlaceholder: '화상 회의 URL (예: https://meet.google.com/...)',
    crawlPanelTitle: '캠페인 게시물 공식 수치 일괄 입력 (지표 일괄 스냅샷)',
    crawlPanelHint: '한 줄에 하나씩 입력: postUrl, views, likes, comments, shares, saves (쉼표 또는 탭 구분). 브랜드 대시보드와 상한 내 성과 보너스가 즉시 재계산됩니다.',
    crawlSingleCta: '단건 수치 기록',
    crawlBatchCta: '일괄 스냅샷 반영',
    lockSettlementCta: 'D+7~14 정산 확정 잠금',
    approveDraftCta: '사전 시안 승인',
    templatePassTitle: '브랜드 전용 템플릿 패스 발급·관리',
    createPassCta: '전용 템플릿 패스 발급',
  },
  ops: {
    viewCard: '카드',
    viewTable: '표',
    searchPlaceholder: '캠페인명, 브리프, 포맷 검색…',
    productionSearchPlaceholder: '제작 프로젝트명, 브리프 검색…',
    modeCol: '진행 방식',
    stageCol: '진행 단계',
    metricsCol: '실시간 지표',
    updatedCol: '최근 업데이트',
    openAction: '열기',
    postsCount: '게시 {count}건',
    viewsCount: '조회 {views}',
    noPostsYet: '게시 대기',
    explainers: {
      campaignsTitle: '캠페인 3가지 운영 구조',
      campaignsSubtitle: '브랜드가 포맷을 어디까지 고정하고 크리에이터에게 열어줄지 선택합니다.',
      modes: {
        locked_format: {
          badge: '고정 포맷',
          title: '고정 포맷 확산',
          desc: '검증된 마스터 포맷 하나에 각 크리에이터의 얼굴과 스타일을 확산합니다.',
          ratioLabel: '세로 고정 포맷',
          metricTag: '포맷 통일',
        },
        freestyle: {
          badge: '자유 구성',
          title: '자유 제작',
          desc: '필수 제품 컷과 메시지만 고정하고 9:16·4:5·16:9 등 자율 연출로 제작합니다.',
          ratioLabel: '비율 자유',
          metricTag: '자율 연출',
        },
        contest: {
          badge: '수상작 선별',
          title: '공모전',
          desc: '공개 참여작을 넓게 모집해 성과가 검증된 수상작 중심으로 확산합니다.',
          ratioLabel: '응모 → 수상작 선정',
          metricTag: '성과 기반 선별',
        },
      },
      productionTitle: '영상 단건 제작 진행 흐름',
      productionSubtitle: '브리프 접수부터 스토리보드 합의·컷 검수·마스터 납품까지 한 룸에서 진행됩니다.',
      productionSteps: {
        brief: '브리프 확정',
        storyboard: '스토리보드 합의',
        draft: '시안 컷 검수',
        master: '최종 납품',
      },
    },
  },
};
