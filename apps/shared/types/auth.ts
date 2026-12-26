export interface AccountProfile {
    id: string;
    email: string;
    username: string;
    fullName: string;
    dob: string | null;
    nation: string | null;
    avatarUrl: string | null;
    emailVerified: boolean;
    hasPassword: boolean;
}

export interface Registration {
    email: string;
    username: string;
    fullName: string;
    password: string;
    rememberMe?: boolean;
}

export interface ProfileUpdate {
    username: string;
    fullName: string;
    dob: string | null;
    nation: string | null;
}

export interface NoticePreferences {
    emailEnabled: boolean;
    ticketChanges: boolean;
    dueSoon: boolean;
    dueSoonHours: number;
}
export interface AccountStats {
    assigned: number;
    done: number;
    onTime: number;
    late: number;
    efficiency: number;
    preferences: NoticePreferences;
}
