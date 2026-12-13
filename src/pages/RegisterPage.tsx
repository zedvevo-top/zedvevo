import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Eye, EyeOff, Mail, Lock, User, Play, Upload, X, Loader2 } from 'lucide-react'
import { supabase, isConfigured } from '@/lib/supabase'
import { useAuthStore } from '@/store'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/ui/use-toast'

const registerSchema = z.object({
  fullName: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  phone: z.string().min(7, 'Phone number must be at least 7 digits'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords don't match",
  path: ['confirmPassword'],
})

type RegisterForm = z.infer<typeof registerSchema>

export default function RegisterPage() {
  const navigate = useNavigate()
  const { fetchUser, loginDemo } = useAuthStore()
  const { signInWithGoogle } = useAuth()
  const { toast } = useToast()
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
  })

  const handleGoogleSignUp = async () => {
    setGoogleLoading(true)
    try {
      await signInWithGoogle()
      toast({ title: 'Welcome to ZedVevo!' })
      navigate('/')
    } catch (err: unknown) {
      const msg = (err as Error)?.message || 'Google sign-in failed'
      if (!msg.includes('popup-closed-by-user')) {
        toast({ title: 'Google Sign-In failed', description: msg, variant: 'destructive' })
      }
    } finally {
      setGoogleLoading(false)
    }
  }

  const handleDemoLogin = () => {
    loginDemo()
    toast({ title: 'Welcome to ZedVevo Demo!' })
    navigate('/')
  }

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (!file.type.startsWith('image/')) {
      toast({ title: 'Error', description: 'Please select an image file', variant: 'destructive' })
      return
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({ title: 'Error', description: 'File size must be less than 5MB', variant: 'destructive' })
      return
    }

    setPhotoFile(file)
    const reader = new FileReader()
    reader.onload = (e) => {
      setPhotoPreview(e.target?.result as string)
    }
    reader.readAsDataURL(file)
  }

  const clearPhoto = () => {
    setPhotoFile(null)
    setPhotoPreview(null)
  }

  const onSubmit = async (data: RegisterForm) => {
    if (!isConfigured || !supabase) {
      toast({
        title: 'Demo Mode',
        description: 'Connect Supabase to enable real registration',
        variant: 'destructive',
      })
      return
    }
    setIsLoading(true)
    try {
      const { error: signUpError, data: signUpData } = await supabase.auth.signUp({
        email: data.email,
        password: data.password,
        options: {
          data: {
            full_name: data.fullName,
          },
        },
      })

      if (signUpError) {
        const isRate = signUpError.message?.toLowerCase().includes('rate');
        toast({
          title: isRate ? 'Please wait a moment' : 'Registration failed',
          description: isRate ? 'Too many registration requests. Please wait 60 seconds and try again.' : signUpError.message,
          variant: 'destructive',
        })
        return
      }

      if (signUpData.user) {
        let avatarUrl: string | undefined

        // Upload photo if provided
        if (photoFile) {
          try {
            const fileExt = photoFile.name.split('.').pop()
            const fileName = `${signUpData.user.id}-${Date.now()}.${fileExt}`
            const { error: uploadError, data: uploadData } = await supabase.storage
              .from('avatars')
              .upload(fileName, photoFile, { upsert: true })

            if (uploadError) {
              console.error('Photo upload error:', uploadError)
              toast({ title: 'Warning', description: 'Photo upload failed, but account was created' })
            } else if (uploadData) {
              const { data: urlData } = await supabase.storage
                .from('avatars')
                .getPublicUrl(uploadData.path)
              avatarUrl = urlData.publicUrl
            }
          } catch (photoError) {
            console.error('Photo upload error:', photoError)
          }
        }

        // Create profile
        const { error: profileError } = await supabase.from('profiles').insert({
          id: signUpData.user.id,
          email: data.email,
          full_name: data.fullName,
          phone_number: data.phone,
          username: data.fullName.trim(), // Spaces allowed, trimmed
          avatar_url: avatarUrl,
        })

        if (profileError) {
          console.error('Profile creation error:', profileError)
        }
      }

      await fetchUser()
      toast({ title: 'Account created successfully!' })
      navigate('/')
    } catch {
      toast({
        title: 'An error occurred',
        variant: 'destructive',
      })
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-16 bg-gradient-to-b from-electric-blue/10 to-transparent">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl">Create Account</CardTitle>
          <CardDescription>Join ZedVevo and start streaming</CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            type="button"
            variant="outline"
            className="w-full gap-2 font-medium mb-4"
            onClick={handleGoogleSignUp}
            disabled={googleLoading || isLoading}
          >
            {googleLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <svg className="h-4 w-4" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
              </svg>
            )}
            Continue with Google
          </Button>

          <div className="relative mb-4">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border" />
            </div>
            <div className="relative flex justify-center text-[10px] uppercase">
              <span className="bg-card px-2 text-muted-foreground">Or with email</span>
            </div>
          </div>

          {!isConfigured && (
            <div className="mb-4 p-3 bg-muted/50 border border-border rounded-lg text-xs text-muted-foreground">
              Use <span className="font-medium text-foreground">Continue with Google</span> above for instant Firebase account creation, or try demo mode.
              <Button onClick={handleDemoLogin} className="w-full mt-2" variant="outline" size="sm">
                <Play className="h-4 w-4 mr-2" /> Try Demo Mode
              </Button>
            </div>
          )}
          
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <Input
              label="Full Name"
              type="text"
              placeholder="John Doe"
              leftIcon={<User className="h-4 w-4" />}
              error={errors.fullName?.message}
              {...register('fullName')}
            />

            <Input
              label="Email"
              type="email"
              placeholder="you@example.com"
              leftIcon={<Mail className="h-4 w-4" />}
              error={errors.email?.message}
              {...register('email')}
            />

            <Input
              label="Phone Number"
              type="tel"
              placeholder="+260 9xx xxx xxx"
              error={errors.phone?.message}
              {...register('phone')}
            />

            <div className="relative">
              <Input
                label="Password"
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                leftIcon={<Lock className="h-4 w-4" />}
                error={errors.password?.message}
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-9 text-gray-400 hover:text-white"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <Input
              label="Confirm Password"
              type="password"
              placeholder="••••••••"
              leftIcon={<Lock className="h-4 w-4" />}
              error={errors.confirmPassword?.message}
              {...register('confirmPassword')}
            />

            {/* Photo Upload */}
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">
                Profile Photo (Optional)
              </label>
              {photoPreview ? (
                <div className="relative w-20 h-20 rounded-lg overflow-hidden bg-muted mb-2">
                  <img src={photoPreview} alt="Preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={clearPhoto}
                    className="absolute top-1 right-1 bg-red-600 hover:bg-red-700 rounded-full p-1"
                  >
                    <X className="h-3 w-3 text-white" />
                  </button>
                </div>
              ) : null}
              <label className="flex items-center justify-center gap-2 px-4 py-2 border border-dashed border-gray-500 rounded-lg cursor-pointer hover:border-gray-300 transition-colors">
                <Upload className="h-4 w-4" />
                <span className="text-sm">Click to upload photo</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  className="hidden"
                  disabled={isLoading}
                />
              </label>
              <p className="text-xs text-gray-500 mt-1">Max 5MB, JPG/PNG</p>
            </div>

            <Button type="submit" className="w-full" isLoading={isLoading}>
              Create Account
            </Button>
          </form>

          <p className="mt-4 text-xs text-gray-500 text-center">
            By signing up, you agree to our{' '}
            <Link to="/terms" className="text-electric hover:underline">Terms of Service</Link>
            {' '}and{' '}
            <Link to="/privacy" className="text-electric hover:underline">Privacy Policy</Link>
          </p>

          <div className="mt-6 text-center text-sm text-gray-400">
            Already have an account?{' '}
            <Link to="/login" className="text-electric hover:underline">
              Sign in
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
