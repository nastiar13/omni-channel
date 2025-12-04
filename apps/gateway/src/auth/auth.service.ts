import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { UserRepository, TenantRepository } from '@libs/database';

export class AuthService {
    private userRepository: UserRepository;
    private tenantRepository: TenantRepository;
    private readonly JWT_SECRET = process.env.JWT_SECRET || 'default_secret_do_not_use_in_prod';

    constructor() {
        this.userRepository = new UserRepository();
        this.tenantRepository = new TenantRepository();
    }

    async register(data: { email: string; password: string; name: string; tenantName: string }) {
        const existingUser = await this.userRepository.findByEmail(data.email);
        if (existingUser)
        {
            throw new Error('User already exists');
        }

        // Create Tenant first
        const tenant = await this.tenantRepository.create({
            name: data.tenantName,
            apiKey: 'key_' + Date.now(), // Simple generation for now
            plan: 'free'
        });

        // Hash password
        const passwordHash = await bcrypt.hash(data.password, 10);

        // Create User
        const user = await this.userRepository.create({
            email: data.email,
            passwordHash,
            name: data.name,
            role: 'admin',
            tenantId: tenant._id
        });

        return this.generateToken(user);
    }

    async login(data: { email: string; password: string }) {
        const user = await this.userRepository.findByEmail(data.email);
        if (!user)
        {
            throw new Error('Invalid credentials');
        }

        const isMatch = await bcrypt.compare(data.password, user.passwordHash);
        if (!isMatch)
        {
            throw new Error('Invalid credentials');
        }

        return this.generateToken(user);
    }

    private generateToken(user: any) {
        const payload = {
            sub: user._id,
            email: user.email,
            role: user.role,
            tenantId: user.tenantId
        };
        return {
            accessToken: jwt.sign(payload, this.JWT_SECRET, { expiresIn: '1d' }),
            user: {
                id: user._id,
                email: user.email,
                name: user.name,
                role: user.role,
                tenantId: user.tenantId
            }
        };
    }

    verifyToken(token: string) {
        try
        {
            return jwt.verify(token, this.JWT_SECRET);
        } catch (error)
        {
            return null;
        }
    }
}
