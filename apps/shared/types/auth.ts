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
}

export interface ProfileUpdate {
    username: string;
    fullName: string;
    dob: string | null;
    nation: string | null;
}
