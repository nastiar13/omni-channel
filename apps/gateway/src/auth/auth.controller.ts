import { Request, Response, Router } from 'express';
import { AuthService } from './auth.service';

const router = Router();
const authService = new AuthService();

router.post('/register', async (req: Request, res: Response) => {
    try
    {
        const result = await authService.register(req.body);
        res.json(result);
    } catch (error: any)
    {
        res.status(400).json({ message: error.message });
    }
});

router.post('/login', async (req: Request, res: Response) => {
    try
    {
        const result = await authService.login(req.body);
        res.json(result);
    } catch (error: any)
    {
        res.status(401).json({ message: error.message });
    }
});

export const authRoutes = router;
