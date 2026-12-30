import gradlewScript from './templates/gradlew?raw';
import { GRADLE_WRAPPER_JAR_BASE64 } from './templates/wrapperJar';
import { isKotlinKeyword } from './gradleLexer';
import { upsertProperty } from './properties';
import { isValidProjectName } from './planner';
import type { TemplateKind } from './types';

export { GRADLE_WRAPPER_JAR_BASE64, isValidProjectName };
export type { TemplateKind };

export interface BlankProjectOptions {
  template?: TemplateKind;
  packageName?: string;
  compileSdk?: string;
  minSdk?: number;
  sdkDir?: string;
  agpVersion?: string;
  kotlinVersion?: string;
  gradleVersion?: string;
}

function sourceDir(packageName: string): string {
  return packageName ? `${packageName.replace(/\./g, '/')}/` : '';
}

function packageHeader(packageName: string): string {
  return packageName ? `package ${packageName}\n\n` : '';
}

function jvmMainSource(packageName: string): string {
  return `${packageHeader(packageName)}fun greet(name: String): String = "Hello, $name!"

fun main() {
    println(greet("Kotlin"))
}
`;
}

function jvmLibrarySource(packageName: string): string {
  return `${packageHeader(packageName)}fun greet(name: String): String = "Hello, $name!"
`;
}

function jvmTestSource(packageName: string, className: string): string {
  return `${packageHeader(packageName)}import kotlin.test.Test
import kotlin.test.assertEquals

class ${className} {
    @Test
    fun greetWorks() {
        assertEquals("Hello, Kotlin!", greet("Kotlin"))
    }
}
`;
}

function kotlinDslSettings(projectName: string, android: boolean): string {
  const pluginRepos = android
    ? `        maven { url = uri("https://maven.aliyun.com/repository/google") }
        maven { url = uri("https://maven.aliyun.com/repository/gradle-plugin") }
        google()
        gradlePluginPortal()
        mavenCentral()`
    : `        maven { url = uri("https://maven.aliyun.com/repository/gradle-plugin") }
        gradlePluginPortal()
        mavenCentral()`;
  const dependencyRepos = android
    ? `dependencyResolutionManagement {
    repositories {
        maven { url = uri("https://maven.aliyun.com/repository/google") }
        maven { url = uri("https://maven.aliyun.com/repository/central") }
        google()
        mavenCentral()
    }
}

`
    : `dependencyResolutionManagement {
    repositories {
        maven { url = uri("https://maven.aliyun.com/repository/central") }
        mavenCentral()
    }
}

`;

  return `pluginManagement {
    repositories {
${pluginRepos}
    }
}

${dependencyRepos}rootProject.name = "${projectName}"
${android ? '\ninclude(":app")\n' : ''}`;
}

function androidAppBuild(packageName: string, compileSdk: string, minSdk: number): string {
  return `import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    kotlin("android")
}

android {
    namespace = "${packageName}"
    compileSdk = ${compileSdk}

    defaultConfig {
        applicationId = "${packageName}"
        minSdk = ${minSdk}
        targetSdk = ${compileSdk}
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlin {
        compilerOptions {
            jvmTarget.set(JvmTarget.JVM_17)
        }
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
}
`;
}

function androidManifest(projectName: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
        android:allowBackup="true"
        android:label="${projectName}"
        android:theme="@android:style/Theme.Material.Light.NoActionBar">
        <activity android:name=".MainActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;
}

function androidActivitySource(packageName: string, projectName: string): string {
  return `package ${packageName}

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.widget.TextView

class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val label = TextView(this).apply {
            text = greeting("${projectName}")
            textSize = 22f
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor("#1E1B2E"))
            setBackgroundColor(Color.parseColor("#F7F5FC"))
        }
        setContentView(label)
    }
}
`;
}

function gradleWrapperProperties(gradleVersion: string): string {
  return `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://mirrors.cloud.tencent.com/gradle/gradle-${gradleVersion}-bin.zip
networkTimeout=10000
validateDistributionUrl=true
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`;
}

const GITIGNORE = `.gradle/
build/
out/
.idea/
*.iml
local.properties
.DS_Store
`;

export function blankProjectFiles(
  projectName: string,
  options: BlankProjectOptions = {}
): Record<string, string> {
  const template = options.template ?? 'app';
  const isAndroid = template === 'android';
  const isApp = template === 'app' || isAndroid;
  const packageName = options.packageName?.trim() || (isAndroid ? 'com.example.app' : '');
  const dir = sourceDir(packageName);
  const gradleVersion = options.gradleVersion || (isAndroid ? '8.11.1' : '8.10.2');
  const kotlinVersion = options.kotlinVersion || '2.1.0';
  const agpVersion = options.agpVersion || '8.9.3';

  const files: Record<string, string> = {
    'settings.gradle.kts': kotlinDslSettings(projectName, isAndroid),
    'gradle.properties': isAndroid
      ? 'org.gradle.jvmargs=-Xmx1536m -Dfile.encoding=UTF-8\nkotlin.code.style=official\n'
      : 'org.gradle.jvmargs=-Xmx1024m -Dfile.encoding=UTF-8\nkotlin.code.style=official\n',
    'gradle/wrapper/gradle-wrapper.properties': gradleWrapperProperties(gradleVersion),
    '.gitignore': GITIGNORE,
    gradlew: gradlewScript
  };

  if (isAndroid) {
    const compileSdk = /^\d+$/.test(options.compileSdk || '') ? (options.compileSdk as string) : '36';
    const minSdk = options.minSdk && options.minSdk > 0 ? options.minSdk : 24;
    const packagePath = sourceDir(packageName);
    files['build.gradle.kts'] = `plugins {
    id("com.android.application") version "${agpVersion}" apply false
    kotlin("android") version "${kotlinVersion}" apply false
}
`;
    files['app/build.gradle.kts'] = androidAppBuild(packageName, compileSdk, minSdk);
    files['app/src/main/AndroidManifest.xml'] = androidManifest(projectName);
    files[`app/src/main/kotlin/${packagePath}MainActivity.kt`] = androidActivitySource(packageName, projectName);
    files[`app/src/main/kotlin/${packagePath}Greeting.kt`] = `${packageHeader(packageName)}fun greeting(app: String): String = "Hello, $app!"
`;
    files[`app/src/test/kotlin/${packagePath}GreetingTest.kt`] = `${packageHeader(packageName)}import org.junit.Assert.assertEquals
import org.junit.Test

class GreetingTest {
    @Test
    fun greetingUsesProjectName() {
        assertEquals("Hello, ${projectName}!", greeting("${projectName}"))
    }
}
`;
    files['app/proguard-rules.pro'] = '# Project-specific ProGuard rules.\n';
    if (options.sdkDir?.trim()) {
      files['local.properties'] = upsertProperty('', 'sdk.dir', options.sdkDir.trim());
    }
    return files;
  }

  const mainClass = packageName ? `${packageName}.MainKt` : 'MainKt';
  files['build.gradle.kts'] = `import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    kotlin("jvm") version "${kotlinVersion}"
${isApp ? '    application\n' : ''}}

repositories {
    maven { url = uri("https://maven.aliyun.com/repository/central") }
    mavenCentral()
}

dependencies {
    testImplementation(kotlin("test"))
}
${isApp ? `
application {
    mainClass.set("${mainClass}")
}
` : ''}
kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

tasks.test {
    useJUnitPlatform()
}
`;
  files[`src/main/kotlin/${dir}${isApp ? 'Main' : 'Greeter'}.kt`] = isApp
    ? jvmMainSource(packageName)
    : jvmLibrarySource(packageName);
  files[`src/test/kotlin/${dir}${isApp ? 'MainTest' : 'GreeterTest'}.kt`] = jvmTestSource(
    packageName,
    isApp ? 'MainTest' : 'GreeterTest'
  );
  return files;
}

export function isValidPackageName(name: string): boolean {
  if (!name) return false;
  return name.split('.').every(
    (segment) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(segment) && !isKotlinKeyword(segment) && segment !== '_'
  );
}

export function parseJavaMajor(versionLine: string): number | null {
  const match = versionLine.match(/version\s+"([^"]+)"/);
  if (!match) return null;
  const parts = match[1].split('.');
  const major = parts[0] === '1' && parts.length > 1 ? Number(parts[1]) : Number(parts[0]);
  return Number.isInteger(major) && major > 0 ? major : null;
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}
