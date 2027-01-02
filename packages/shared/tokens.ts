export const GYMFLOW_COLORS = {
    navy: "#101329",
    primary: "#3838F5",
    lavender: "#C8C1FF",
    mint: "#A1EAD2",
    yellow: "#FFD76A",
    skyBlue: "#AFE1FF",
    coral: "#FFADAD",
    background: "#E8EDF7",
    mobileBg: "#F9F9F7",
    white: "#FFFFFF",
    ink: "#101329",
    muted: "#5B607A"
} as const;

export const GYMFLOW_RADIUS = {
    cardOwner: 22,
    cardMobile: 24,
    pill: 9999,
    button: 14
} as const;

export const GYMFLOW_SHADOWS = {
    ownerCard: "4px 4px 0px #101329",
    ownerCardHover: "6px 6px 0px #101329",
    mobileCard: "0px 6px 18px rgba(16, 19, 41, 0.06)"
} as const;

export const GYMFLOW_MOTION = {
    buttonPressMs: 120,
    cardHoverMs: 200,
    navigationMs: 260,
    cardStaggerMs: 70,
    chartEntranceMs: 750,
    counterMs: 750
} as const;
